import { loadImage } from '@/lib/download';
import type { Camera, Film, PresetData, StoredLogo } from '@/lib/models';
import { cameraFromRow, cameraToRow, filmFromRow, filmToRow, logoFromRow, logoToRow, type CameraRow, type FilmRow, type LogoRow } from '@/lib/preset-mapping';
import { replaceStripDesigns } from '@/lib/strip-designs-repo';
import { deleteObjectBatches, downloadObjectsPartial, uploadObject } from '@/lib/storage-objects';
import { createClient } from '@/lib/supabase/browser';

type Client = ReturnType<typeof createClient>;
interface PresetRows { cameras: CameraRow[]; films: FilmRow[]; logos: LogoRow[] }
const logoCache = new Map<string, Blob>();
let cacheGeneration = 0;
export function clearLogoCache(): void { cacheGeneration++; logoCache.clear(); }
export interface RestoreProgress { stage: 'upload' | 'save'; completed: number; total: number; percent: number }
export interface PresetReadResult extends PresetData { failedLogoIds: string[] }
function definitelyRejected(status: number): boolean { return status >= 400 && status < 500 && status !== 408 && status !== 429; }

// 0005 마이그레이션 전 DB에는 cameras 노출 칸이 없다 — 그 칸 없이 읽고 쓰고, 프리셋 모달의 노출 입력을 숨긴다.
let exposureColumnsAvailable = true;
export function cameraExposureAvailable(): boolean { return exposureColumnsAvailable; }
export function isMissingExposureColumn(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown; message?: unknown };
  return (candidate.code === '42703' || candidate.code === 'PGRST204')
    && typeof candidate.message === 'string' && /\b(?:auto_exposure|aperture_spec|shutter_spec)\b/i.test(candidate.message);
}
/** 노출 칸이 없다는 오류면 이 세션 동안 그 칸을 끄고 한 번 다시 실행한다. */
async function retryWithoutExposure<T extends { error: unknown }>(run: () => PromiseLike<T>): Promise<T> {
  const result = await run();
  if (!exposureColumnsAvailable || !isMissingExposureColumn(result.error)) return result;
  exposureColumnsAvailable = false;
  return run();
}
function cameraColumns(): string { return `id,brand,model,lens,logo_id${exposureColumnsAvailable ? ',auto_exposure,aperture_spec,shutter_spec' : ''}`; }

async function readRows(client: Client): Promise<PresetRows> {
  const [cameras, films, logos] = await Promise.all([
    retryWithoutExposure(() => client.from('cameras').select(cameraColumns())),
    client.from('films').select('id,brand,name,iso,logo_id'),
    client.from('logos').select('id,storage_key,mime,bytes,width,height,source_url,title'),
  ]);
  if (cameras.error) throw cameras.error;
  if (films.error) throw films.error;
  if (logos.error) throw logos.error;
  return { cameras: cameras.data as unknown as CameraRow[], films: films.data as FilmRow[], logos: logos.data as LogoRow[] };
}

function referencedLogoIds(rows: Pick<PresetRows, 'cameras' | 'films'>): Set<string> {
  return new Set([...rows.cameras, ...rows.films].flatMap((row) => row.logo_id ? [row.logo_id] : []));
}

export async function readPresets(): Promise<PresetReadResult> {
  const generation = cacheGeneration;
  const rows = await readRows(createClient());
  const referenced = referencedLogoIds(rows);
  const logos = rows.logos.filter((logo) => referenced.has(logo.id));
  const missingKeys = logos.map((logo) => logo.storage_key).filter((key) => !logoCache.has(key));
  const downloaded = await downloadObjectsPartial(missingKeys);
  if (generation === cacheGeneration) for (const [key, blob] of downloaded) logoCache.set(key, blob);
  const availableLogos = logos.flatMap((row) => {
    const blob = logoCache.get(row.storage_key);
    return blob ? [logoFromRow(row, blob.type === row.mime ? blob : blob.slice(0, blob.size, row.mime))] : [];
  });
  const availableIds = new Set(availableLogos.map((logo) => logo.id));
  return {
    cameras: rows.cameras.map(cameraFromRow),
    films: rows.films.map(filmFromRow),
    logos: availableLogos,
    failedLogoIds: [...referenced].filter((id) => !availableIds.has(id)),
  };
}

export function selectedLogoOrThrow(logoId: string | undefined, data: PresetData, failedLogoIds: string[]): StoredLogo | undefined {
  if (!logoId) return undefined;
  const logo = data.logos.find((item) => item.id === logoId);
  if (!logo || failedLogoIds.includes(logoId)) throw new Error('로고를 불러오지 못했습니다. 새로고침해 주세요.');
  return logo;
}

async function stageLogo(logo: StoredLogo, pendingKeys: string[], onProgress?: (percent: number) => void): Promise<LogoRow> {
  const image = await loadImage(logo.blob);
  if (!image.naturalWidth || !image.naturalHeight) throw new Error('로고 크기를 읽을 수 없습니다.');
  const key = await uploadObject('logo', logo.blob, pendingKeys, onProgress);
  return logoToRow(logo, key, image.naturalWidth, image.naturalHeight);
}

// Remove objects before their unreferenced rows, allowing a later retry if R2 fails.
async function removeUnreferencedLogos(client: Client, onlyKeys?: Set<string>): Promise<void> {
  const rows = await readRows(client);
  const referenced = referencedLogoIds(rows);
  const referencedKeys = new Set(rows.logos.filter((logo) => referenced.has(logo.id)).map((logo) => logo.storage_key));
  for (const logo of rows.logos) {
    if (referenced.has(logo.id) || (onlyKeys && !onlyKeys.has(logo.storage_key))) continue;
    if (!referencedKeys.has(logo.storage_key)) {
      await deleteObjectBatches([logo.storage_key]);
      logoCache.delete(logo.storage_key);
    }
    const { error } = await client.from('logos').delete().eq('id', logo.id).eq('storage_key', logo.storage_key);
    if (error) throw error;
  }
}

// A network error can follow a successful DB write. Never delete a key still in a logo row.
async function cleanupFailedUploads(client: Client, keys: string[]): Promise<void> {
  if (!keys.length) return;
  try {
    await removeUnreferencedLogos(client, new Set(keys));
    const rows = await readRows(client);
    const retained = new Set(rows.logos.map((logo) => logo.storage_key));
    const unused = keys.filter((key) => !retained.has(key));
    await deleteObjectBatches(unused);
    for (const key of unused) logoCache.delete(key);
  } catch { /* Keep the original error and retain keys whose ownership is uncertain. */ }
}

export async function savePreset(store: 'cameras', value: Camera, logo?: StoredLogo): Promise<{ cleanupFailed: boolean }>;
export async function savePreset(store: 'films', value: Film, logo?: StoredLogo): Promise<{ cleanupFailed: boolean }>;
export async function savePreset(store: 'cameras' | 'films', value: Camera | Film, logo?: StoredLogo): Promise<{ cleanupFailed: boolean }> {
  const client = createClient();
  const generation = cacheGeneration;
  const before = await readRows(client);
  const existingLogo = logo && before.logos.find((row) => row.id === logo.id);
  if (logo && (logo.id !== value.logoId || (existingLogo && logoCache.get(existingLogo.storage_key) !== logo.blob))) throw new Error('선택한 로고가 올바르지 않습니다.');
  if (value.logoId && !logo && !before.logos.some((row) => row.id === value.logoId)) throw new Error('선택한 로고를 찾을 수 없습니다.');
  const pendingKeys: string[] = [];
  let presetSaved = false;
  let logoWriteAttempted = false;
  let writeRejected = false;
  try {
    if (logo && !existingLogo) {
      const row = await stageLogo(logo, pendingKeys);
      if (generation === cacheGeneration) logoCache.set(row.storage_key, logo.blob);
      logoWriteAttempted = true;
      const result = await client.from('logos').insert(row);
      if (result.error) { writeRejected = definitelyRejected(result.status); throw result.error; }
    }
    if (store === 'cameras' && 'model' in value) {
      const result = await retryWithoutExposure(() => client.from('cameras').upsert(cameraToRow(value, exposureColumnsAvailable), { onConflict: 'user_id,id', defaultToNull: false }));
      if (result.error) { writeRejected = definitelyRejected(result.status); throw result.error; }
    } else if (store === 'films' && 'iso' in value) {
      const result = await client.from('films').upsert(filmToRow(value), { onConflict: 'user_id,id', defaultToNull: false });
      if (result.error) { writeRejected = definitelyRejected(result.status); throw result.error; }
    } else throw new Error('프리셋 종류가 올바르지 않습니다.');
    presetSaved = true;
    try { await removeUnreferencedLogos(client); return { cleanupFailed: false }; }
    catch { return { cleanupFailed: true }; }
  } catch (error) {
    if (!presetSaved) {
      if (!logoWriteAttempted) { try { await deleteObjectBatches(pendingKeys); } catch { /* 원래 오류를 유지한다. */ } }
      else if (writeRejected) await cleanupFailedUploads(client, pendingKeys);
    }
    throw error;
  }
}

export async function deletePreset(store: 'cameras' | 'films', id: string): Promise<void> {
  const client = createClient();
  const { error } = await client.from(store).delete().eq('id', id);
  if (error) throw error;
  await removeUnreferencedLogos(client);
}

async function removeRows(client: Client, table: 'cameras' | 'films', ids: string[]): Promise<void> {
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await client.from(table).delete().in('id', ids.slice(i, i + 100));
    if (error) throw error;
  }
}

async function cleanupReplacedKeys(client: Client, before: PresetRows, replacedIds: Set<string>): Promise<void> {
  const currentKeys = new Set((await readRows(client)).logos.map((logo) => logo.storage_key));
  const oldKeys = before.logos.filter((logo) => replacedIds.has(logo.id) && !currentKeys.has(logo.storage_key)).map((logo) => logo.storage_key);
  await deleteObjectBatches(oldKeys);
  for (const key of oldKeys) logoCache.delete(key);
}

/**
 * 띠 디자인 결과 — 카메라·필름 교체가 끝난 뒤 따로 처리해, 디자인만 못 가져와도 복원 전체를 실패로 보지 않는다.
 * designsSkipped: 0006 전 DB라 건너뜀, designsFailed: 디자인 저장 중 오류.
 */
export interface RestoreResult { designsSkipped: boolean; designsFailed: boolean }
export async function replacePresets(data: PresetData, onProgress?: (progress: RestoreProgress) => void): Promise<RestoreResult> {
  const client = createClient();
  const generation = cacheGeneration;
  const before = await readRows(client);
  const referenced = new Set([...data.cameras, ...data.films].flatMap((preset) => preset.logoId ? [preset.logoId] : []));
  if ([...referenced].some((id) => !data.logos.some((logo) => logo.id === id))) throw new Error('참조하는 로고가 백업에 없습니다.');
  const pendingKeys: string[] = [];
  let logoWriteAttempted = false;
  let writeRejected = false;
  const replacedIds = new Set<string>();
  try {
    const staged: { row: LogoRow; logo: StoredLogo }[] = [];
    const logos = data.logos.filter((item) => referenced.has(item.id));
    for (const logo of logos) {
      const completed = staged.length;
      onProgress?.({ stage: 'upload', completed, total: logos.length, percent: 0 });
      const row = await stageLogo(logo, pendingKeys, (percent) => onProgress?.({ stage: 'upload', completed, total: logos.length, percent }));
      staged.push({ row, logo });
      onProgress?.({ stage: 'upload', completed: staged.length, total: logos.length, percent: 0 });
    }
    onProgress?.({ stage: 'save', completed: logos.length, total: logos.length, percent: 0 });
    if (staged.length) {
      logoWriteAttempted = true;
      for (const { row } of staged) replacedIds.add(row.id);
      const result = await client.from('logos').upsert(staged.map(({ row }) => row), { onConflict: 'user_id,id', defaultToNull: false });
      if (result.error) { writeRejected = definitelyRejected(result.status); throw result.error; }
      if (generation === cacheGeneration) for (const { row, logo } of staged) logoCache.set(row.storage_key, logo.blob);
    }
    if (data.cameras.length) {
      const result = await retryWithoutExposure(() => client.from('cameras').upsert(data.cameras.map((camera) => cameraToRow(camera, exposureColumnsAvailable)), { onConflict: 'user_id,id', defaultToNull: false }));
      if (result.error) { writeRejected = definitelyRejected(result.status); throw result.error; }
    }
    if (data.films.length) {
      const result = await client.from('films').upsert(data.films.map(filmToRow), { onConflict: 'user_id,id', defaultToNull: false });
      if (result.error) { writeRejected = definitelyRejected(result.status); throw result.error; }
    }
    const cameraIds = new Set(data.cameras.map(({ id }) => id));
    const filmIds = new Set(data.films.map(({ id }) => id));
    // Upsert retained IDs so photos keep their references; delete only removed IDs.
    await removeRows(client, 'cameras', before.cameras.filter(({ id }) => !cameraIds.has(id)).map(({ id }) => id));
    await removeRows(client, 'films', before.films.filter(({ id }) => !filmIds.has(id)).map(({ id }) => id));
    await removeUnreferencedLogos(client);
    await cleanupReplacedKeys(client, before, replacedIds);
  } catch (error) {
    if (logoWriteAttempted) { try { await cleanupReplacedKeys(client, before, replacedIds); } catch { /* 원래 오류를 유지한다. */ } }
    if (!logoWriteAttempted) { try { await deleteObjectBatches(pendingKeys); } catch { /* 원래 오류를 유지한다. */ } }
    else if (writeRejected) await cleanupFailedUploads(client, pendingKeys);
    throw error;
  }
  // 띠 디자인이 든 백업만 디자인을 교체한다(구버전 백업은 그대로 둔다). 0006 전 DB면 건너뛴다.
  if (!data.designs) return { designsSkipped: false, designsFailed: false };
  try { return { designsSkipped: !(await replaceStripDesigns(data.designs)), designsFailed: false }; }
  catch { return { designsSkipped: false, designsFailed: true }; }
}
