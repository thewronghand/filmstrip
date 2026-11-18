import { loadImage } from '@/lib/download';
import type { Camera, Film, PresetData, StoredLogo } from '@/lib/models';
import { cameraFromRow, cameraToRow, filmFromRow, filmToRow, logoFromRow, logoToRow, type CameraRow, type FilmRow, type LogoRow } from '@/lib/preset-mapping';
import { deleteObjectBatches, downloadObjects, uploadObject } from '@/lib/storage-objects';
import { createClient } from '@/lib/supabase/browser';

type Client = ReturnType<typeof createClient>;
interface PresetRows { cameras: CameraRow[]; films: FilmRow[]; logos: LogoRow[] }
const logoCache = new Map<string, Blob>();
function definitelyRejected(status: number): boolean { return status >= 400 && status < 500 && status !== 408 && status !== 429; }

async function readRows(client: Client): Promise<PresetRows> {
  const [cameras, films, logos] = await Promise.all([
    client.from('cameras').select('id,brand,model,lens,logo_id'),
    client.from('films').select('id,brand,name,iso,logo_id'),
    client.from('logos').select('id,storage_key,mime,bytes,width,height,source_url,title'),
  ]);
  if (cameras.error) throw cameras.error;
  if (films.error) throw films.error;
  if (logos.error) throw logos.error;
  return { cameras: cameras.data as CameraRow[], films: films.data as FilmRow[], logos: logos.data as LogoRow[] };
}

function referencedLogoIds(rows: Pick<PresetRows, 'cameras' | 'films'>): Set<string> {
  return new Set([...rows.cameras, ...rows.films].flatMap((row) => row.logo_id ? [row.logo_id] : []));
}

export async function readPresets(): Promise<PresetData> {
  const rows = await readRows(createClient());
  const referenced = referencedLogoIds(rows);
  const logos = rows.logos.filter((logo) => referenced.has(logo.id));
  const missingKeys = logos.map((logo) => logo.storage_key).filter((key) => !logoCache.has(key));
  const downloaded = await downloadObjects(missingKeys);
  for (const [key, blob] of downloaded) logoCache.set(key, blob);
  return {
    cameras: rows.cameras.map(cameraFromRow),
    films: rows.films.map(filmFromRow),
    logos: logos.map((row) => {
      const blob = logoCache.get(row.storage_key);
      if (!blob) throw new Error('로고를 불러오지 못했습니다.');
      return logoFromRow(row, blob.type === row.mime ? blob : blob.slice(0, blob.size, row.mime));
    }),
  };
}

async function stageLogo(logo: StoredLogo, pendingKeys: string[]): Promise<LogoRow> {
  const image = await loadImage(logo.blob);
  if (!image.naturalWidth || !image.naturalHeight) throw new Error('로고 크기를 읽을 수 없습니다.');
  const key = await uploadObject('logo', logo.blob, pendingKeys);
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

export async function savePreset(store: 'cameras', value: Camera, logo?: StoredLogo): Promise<void>;
export async function savePreset(store: 'films', value: Film, logo?: StoredLogo): Promise<void>;
export async function savePreset(store: 'cameras' | 'films', value: Camera | Film, logo?: StoredLogo): Promise<void> {
  const client = createClient();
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
      logoCache.set(row.storage_key, logo.blob);
      logoWriteAttempted = true;
      const result = await client.from('logos').insert(row);
      if (result.error) { writeRejected = definitelyRejected(result.status); throw result.error; }
    }
    if (store === 'cameras' && 'model' in value) {
      const result = await client.from('cameras').upsert(cameraToRow(value), { onConflict: 'user_id,id', defaultToNull: false });
      if (result.error) { writeRejected = definitelyRejected(result.status); throw result.error; }
    } else if (store === 'films' && 'iso' in value) {
      const result = await client.from('films').upsert(filmToRow(value), { onConflict: 'user_id,id', defaultToNull: false });
      if (result.error) { writeRejected = definitelyRejected(result.status); throw result.error; }
    } else throw new Error('프리셋 종류가 올바르지 않습니다.');
    presetSaved = true;
    await removeUnreferencedLogos(client);
  } catch (error) {
    if (!presetSaved) {
      if (!logoWriteAttempted) { try { await deleteObjectBatches(pendingKeys); } catch { /* Preserve the original error. */ } }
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

export async function replacePresets(data: PresetData): Promise<void> {
  const client = createClient();
  const before = await readRows(client);
  const referenced = new Set([...data.cameras, ...data.films].flatMap((preset) => preset.logoId ? [preset.logoId] : []));
  if ([...referenced].some((id) => !data.logos.some((logo) => logo.id === id))) throw new Error('참조하는 로고가 백업에 없습니다.');
  const pendingKeys: string[] = [];
  let logoWriteAttempted = false;
  let writeRejected = false;
  try {
    const staged: { row: LogoRow; logo: StoredLogo }[] = [];
    for (const logo of data.logos.filter((item) => referenced.has(item.id))) staged.push({ row: await stageLogo(logo, pendingKeys), logo });
    if (staged.length) {
      logoWriteAttempted = true;
      const result = await client.from('logos').upsert(staged.map(({ row }) => row), { onConflict: 'user_id,id', defaultToNull: false });
      if (result.error) { writeRejected = definitelyRejected(result.status); throw result.error; }
      for (const { row, logo } of staged) logoCache.set(row.storage_key, logo.blob);
    }
    if (data.cameras.length) {
      const result = await client.from('cameras').upsert(data.cameras.map(cameraToRow), { onConflict: 'user_id,id', defaultToNull: false });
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
    const replacedIds = new Set(staged.map(({ row }) => row.id));
    const currentKeys = new Set((await readRows(client)).logos.map((logo) => logo.storage_key));
    const oldKeys = before.logos.filter((logo) => replacedIds.has(logo.id) && !currentKeys.has(logo.storage_key)).map((logo) => logo.storage_key);
    await deleteObjectBatches(oldKeys);
    for (const key of oldKeys) logoCache.delete(key);
  } catch (error) {
    if (!logoWriteAttempted) { try { await deleteObjectBatches(pendingKeys); } catch { /* Preserve the original error. */ } }
    else if (writeRejected) await cleanupFailedUploads(client, pendingKeys);
    throw error;
  }
}
