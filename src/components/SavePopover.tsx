'use client';

import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Popover } from '@astryxdesign/core/Popover';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { useEffect, useRef, useState } from 'react';
import { ActionButton } from '@/components/ActionButton';
import type { AlbumInputs, RenderedAlbumImages } from '@/lib/album';
import { createExportBundle, createFileOutput, shouldPreRenderForShare, startBatchSave, uniqueExportNames } from '@/lib/batch-export';
import { runSequential, type BatchStatus } from '@/lib/batch';
import { describeError } from '@/lib/errors';
import { canShareFiles, currentExportPlatform, downloadFilesSequentially, hasFileShare, isAbortError, SHARE_CHUNK_SIZE, type ExportPlatform } from '@/lib/export-platform';
import { canCompleteSave, DEFAULT_SAVE_TARGETS, initialPublicChoice, readPublicChoice, readSaveTargets, writePublicChoice, writeSaveTargets, type ExportResult, type SaveTargets } from '@/lib/save-targets';
import type { EditorSnapshot } from '@/lib/album-gallery';
import type { PhotoTransform } from '@/lib/transform';

// albumPublic: 앨범에 실제로 저장돼 있는 이 장의 공개 여부(앨범에 없으면 undefined). 팝오버를 닫았다 열어도 유지되도록 편집기가 들고 있다.
export interface SavePhoto { id: string; name: string; original: Blob; albumId: string | null; newId: string; albumSaved?: boolean; albumPublic?: boolean; transform?: PhotoTransform }
export interface PreparedSave {
  photo: SavePhoto;
  images: RenderedAlbumImages;
  width: number;
  height: number;
  inputs: AlbumInputs;
  snapshot: EditorSnapshot;
}
// savedId·savedPublic: 지금 앨범에 저장돼 있는 이 장의 id와 공개 여부(열 때 이미 저장돼 있었거나 이번 팝오버에서 저장한 값)
// publicOnly: 저장된 내용은 그대로고 공개 여부만 체크값과 다른 장 — 재렌더·재업로드 없이 savedId로 공개 여부만 갱신한다
export interface SaveRow { photo: SavePhoto; render: BatchStatus; upload: BatchStatus; prepared?: PreparedSave; exported: boolean; renderError?: string; uploadError?: string; publicOnly?: boolean; savedId?: string; savedPublic?: boolean }
export function hasPrepared(row: SaveRow): row is SaveRow & { prepared: PreparedSave } { return Boolean(row.prepared); }
interface Props {
  disabled: boolean;
  photos: SavePhoto[];
  overwrite: boolean;
  prepare: (photo: SavePhoto) => Promise<PreparedSave>;
  /** 앨범에 저장하고 저장된 앨범 사진 id를 돌려준다 */
  upload: (prepared: PreparedSave, isPublic: boolean) => Promise<string>;
  /** 공개 여부만 바뀐 앨범 사진(albumId)의 is_public만 갱신한다. photoId는 편집기 사진 id(저장된 공개 값 갱신용) */
  updatePublic: (photoId: string, albumId: string, isPublic: boolean) => Promise<void>;
  /** is_public 칸이 있는 DB인지(0004 미적용이면 '공개' 체크박스를 숨기고 공개로 간주) */
  publicAvailable: boolean;
  onOpenChange: (open: boolean) => void;
  onAlbumComplete: () => void;
  onError: (error: unknown) => void;
}
const renderLabel: Record<BatchStatus, string> = { waiting: '대기', working: '만드는 중', done: '완료', failed: '실패' };
const uploadLabel: Record<BatchStatus, string> = { waiting: '대기', working: '저장 중', done: '완료', failed: '실패' };

type Operation = 'render' | 'upload';
export function saveFailureMessage(error: unknown, operation: Operation): string {
  if (error && typeof error === 'object') {
    if ('status' in error && error.status === 401 || 'code' in error && (error.code === 'PGRST301' || error.code === 'PGRST303')) return '로그인이 만료됐습니다. 다시 로그인해 주세요.';
    if ('status' in error && error.status === 403) return '저장 권한이 없습니다.';
  }
  return describeError(error, operation === 'render' ? '이미지를 만들지 못했습니다.' : '앨범에 저장하지 못했습니다.');
}

export function updateSaveRow(row: SaveRow, operation: Operation, status: BatchStatus, error?: unknown, releasePrepared = false): SaveRow {
  const message = status === 'failed' ? saveFailureMessage(error, operation) : undefined;
  if (operation === 'render') return { ...row, render: status, renderError: message };
  return { ...row, upload: status, uploadError: message, ...((status === 'done' || status === 'failed') && releasePrepared ? { prepared: undefined } : {}) };
}

export function firstSaveError(rows: readonly SaveRow[]): string | null {
  return rows.flatMap((row) => [row.renderError, row.uploadError]).find(Boolean) ?? null;
}

export function initialSaveRows(photos: readonly SavePhoto[], targets: SaveTargets): SaveRow[] {
  return photos.map((photo) => ({
    photo, render: photo.albumSaved && !targets.file ? 'done' : 'waiting', upload: photo.albumSaved ? 'done' : 'waiting', exported: false,
    // 열 때 이미 저장돼 있던 장은 편집기가 들고 있는 실제 저장 값(albumPublic)을 쓴다
    // albumPublic이 undefined면 '모름'(앞선 공개 갱신이 실패해 늦게 반영됐을 수 있음) — 공개 여부만 다시 쓴다
    ...(photo.albumSaved && photo.albumId ? { savedId: photo.albumId, savedPublic: photo.albumPublic } : {}),
  }));
}

/** 열 때 체크 초기값: 모든 장이 앨범에 같은 공개 값으로 저장돼 있으면 그 값, 아니면(새 사진 포함) 기억된 값. */
export function openingPublicChoice(photos: readonly SavePhoto[], remembered: () => boolean): boolean {
  const first = photos[0]?.albumPublic;
  const common = first !== undefined && photos.every((photo) => photo.albumId && photo.albumPublic === first) ? first : undefined;
  return initialPublicChoice(common, remembered);
}

/** 팝오버를 열 때의 행: 저장된 공개 값이 체크 초기값과 다른 장은 처음부터 '공개 여부만 갱신' 대상이다. */
export function openSaveRows(photos: readonly SavePhoto[], targets: SaveTargets, isPublic: boolean): SaveRow[] {
  return rowsForPublicChange(initialSaveRows(photos, targets), isPublic);
}

/** 저장(전체 저장 또는 공개 여부 갱신)이 끝난 장의 앨범 id와 실제 저장된 공개 값을 기록한다. */
export function recordSavedPublic(rows: readonly SaveRow[], photoId: string, albumId: string, isPublic: boolean): SaveRow[] {
  return rows.map((row) => row.photo.id === photoId ? { ...row, savedId: albumId, savedPublic: isPublic } : row);
}

/** 공개 여부 갱신이 실패하면 늦게 커밋됐을 수 있어 저장된 공개 값을 '모름'으로 둔다. */
export function forgetSavedPublic(rows: readonly SaveRow[], photoId: string): SaveRow[] {
  return rows.map((row) => row.photo.id === photoId ? { ...row, savedPublic: undefined } : row);
}

// 공유 모드(iOS)는 한 번에 공유할 묶음(최대 10장)만 미리 렌더해 보관한다. 이미 준비된 장도 묶음 크기에 센다.
export function rowsToPreRender(rows: readonly SaveRow[], targets: SaveTargets, shareMode: boolean, limit = SHARE_CHUNK_SIZE): SaveRow[] {
  if (!targets.file || !shareMode) return [];
  const room = Math.max(0, limit - rows.filter(hasPrepared).length);
  return rows.filter((row) => !hasPrepared(row) && !(row.exported && (!targets.album || row.upload === 'done' || row.publicOnly))).slice(0, room);
}

/** 공유 모드에서 이미 한 묶음 이상 공유했고 남은 장이 있으면 완료 버튼이 다음 묶음 공유가 된다. */
export function completeButtonLabel(rows: readonly SaveRow[], targets: SaveTargets, shareMode: boolean): string {
  if (!shareMode || !targets.file || !rows.some((row) => row.exported)) return '완료';
  // 렌더에 실패한 장은 공유 묶음에 들어가지 않으므로 남은 장에서 뺀다
  const remaining = rows.filter((row) => !row.exported && row.render !== 'failed').length;
  return remaining ? `다음 ${Math.min(SHARE_CHUNK_SIZE, remaining)}장 공유` : '완료';
}

/** 공유한 장 중 앨범 업로드에 쓰지 않을 장은 준비된 이미지를 놓아 다음 묶음을 렌더할 자리를 만든다. */
export function releaseSharedPrepared(rows: readonly SaveRow[], sharedIds: ReadonlySet<string>, uploadingIds: ReadonlySet<string>): SaveRow[] {
  return rows.map((row) => sharedIds.has(row.photo.id) && !uploadingIds.has(row.photo.id) && row.prepared ? { ...row, prepared: undefined } : row);
}

/** Android '공유' 버튼: 아직 공유하지 않은 장 중 다음 묶음(최대 10장, 순서 유지). 렌더에 실패한 장은 공유된 것으로 치지 않아 다음 묶음에서 다시 시도한다. */
export function nextAndroidShareIds(ids: readonly string[], shared: ReadonlySet<string>): string[] {
  return ids.filter((id) => !shared.has(id)).slice(0, SHARE_CHUNK_SIZE);
}

export function androidShareLabel(ids: readonly string[], shared: ReadonlySet<string>, ready: number | null): string | null {
  const next = nextAndroidShareIds(ids, shared);
  const started = ids.some((id) => shared.has(id));
  if (ready !== null) return started ? `다음 ${ready}장 공유` : `공유 ${ready}장`;
  if (!next.length) return null;
  return started ? `다음 ${next.length}장 공유 준비` : '공유';
}

export function readyToSave(rows: readonly SaveRow[], targets: SaveTargets, shareMode: boolean): boolean {
  if (!targets.file || !shareMode) return rows.length > 0;
  return rows.some((row) => hasPrepared(row) || (targets.album && row.upload === 'done'));
}

type UpdateStatus = (id: string, operation: Operation, status: BatchStatus, result?: PreparedSave, error?: unknown, releasePrepared?: boolean) => void;

// 성공과 실패 모두 현재 장의 결과를 놓은 뒤 다음 장을 시작한다.
export async function runAlbumOnlyQueue(
  ids: readonly string[], getRow: (id: string) => SaveRow | undefined,
  prepare: (photo: SavePhoto) => Promise<PreparedSave>, upload: (prepared: PreparedSave) => Promise<void>, updateStatus: UpdateStatus,
): Promise<void> {
  await runSequential(ids, async (id) => {
    const row = getRow(id);
    if (!row || row.upload === 'done') return;
    if (row.upload === 'failed') updateStatus(id, 'upload', 'waiting');
    let prepared = row.prepared;
    if (!prepared) {
      updateStatus(id, 'render', 'working');
      try { prepared = await prepare(row.photo); }
      catch (error) { updateStatus(id, 'render', 'failed', undefined, error); return; }
      updateStatus(id, 'render', 'done');
    }
    updateStatus(id, 'upload', 'working');
    try { await upload(prepared); updateStatus(id, 'upload', 'done', undefined, undefined, true); }
    catch (error) { updateStatus(id, 'upload', 'failed', undefined, error, true); }
    finally { prepared = undefined; }
  }, () => {});
}

// ZIP에는 한 장을 넣고 필요하면 업로드한 후 결과를 놓는다. 실패한 장은 건너뛴다.
export async function runFileQueue(
  ids: readonly string[], getRow: (id: string) => SaveRow | undefined,
  prepare: (photo: SavePhoto) => Promise<PreparedSave>, upload: (prepared: PreparedSave) => Promise<void>,
  addFile: (id: string, prepared: PreparedSave) => Promise<void>, targets: SaveTargets, updateStatus: UpdateStatus,
  isActive: () => boolean = () => true,
): Promise<string[]> {
  const added: string[] = [];
  for (const id of ids) {
    if (!isActive()) break;
    const row = getRow(id);
    if (!row || (row.exported && (!targets.album || row.upload === 'done' || row.publicOnly))) continue;
    let prepared: PreparedSave | undefined;
    updateStatus(id, 'render', 'working');
    try {
      prepared = await prepare(row.photo);
      if (!isActive()) break;
      if (!row.exported) {
        await addFile(id, prepared);
        if (!isActive()) break;
        added.push(id);
      }
      updateStatus(id, 'render', 'done');
    } catch (error) {
      if (!isActive()) break;
      updateStatus(id, 'render', 'failed', undefined, error); continue;
    }
    try {
      if (targets.album && row.upload !== 'done' && !row.publicOnly) {
        updateStatus(id, 'upload', 'working');
        try { await upload(prepared); if (isActive()) updateStatus(id, 'upload', 'done', undefined, undefined, true); }
        catch (error) { if (isActive()) updateStatus(id, 'upload', 'failed', undefined, error, true); }
      }
    } finally { prepared = undefined; }
  }
  return added;
}

// isPublic을 주면 모든 장의 저장된 공개 값이 체크값과 같을 때만 닫는다
export function shouldCloseEditorAfterSave(targets: SaveTargets, result: ExportResult | 'failed', rows: readonly SaveRow[], isPublic?: boolean): boolean {
  return targets.album && result !== 'failed' && result !== 'cancelled' && rows.every((row) => row.render === 'done' && row.upload === 'done' && (!targets.file || row.exported)
    && (isPublic === undefined || row.savedPublic === isPublic));
}

export function restoreCancelledExports(rows: SaveRow[], pendingIds: ReadonlySet<string>): SaveRow[] {
  return rows.map((row) => pendingIds.has(row.photo.id) ? { ...row, exported: false } : row);
}

export function shouldCloseFilePopover(targets: SaveTargets, result: ExportResult | 'failed', rows: readonly SaveRow[]): boolean {
  return !targets.album && result !== 'failed' && result !== 'cancelled' && rows.every((row) => row.render === 'done' && row.exported);
}

// 저장돼 있는 장(열 때 저장돼 있었거나 이번 팝오버에서 저장을 마친 장)은 저장된 공개 값이 체크값과 달라지면
// '공개 여부만 갱신' 대상으로 돌리고, 같아지면 저장 완료로 되돌린다. 아직 저장 안 된 장은 저장할 때 체크값을 쓴다.
export function rowsForPublicChange(rows: readonly SaveRow[], isPublic: boolean): SaveRow[] {
  return rows.map((row) => {
    if (!row.savedId || row.upload === 'working') return row;
    // 모름(undefined)은 체크값과 같다고 보지 않는다 — 항상 공개 여부를 다시 쓴다
    if (row.savedPublic !== isPublic) return row.upload === 'done' ? { ...row, upload: 'waiting', publicOnly: true } : row.publicOnly ? row : { ...row, publicOnly: true };
    if (row.publicOnly) return { ...row, upload: 'done', publicOnly: undefined, uploadError: undefined };
    return row;
  });
}

// 공개 여부만 바뀐 장을 차례로 갱신한다(렌더·업로드 없음). 준비된 이미지는 파일 내보내기에 쓰일 수 있어 놓지 않는다.
export async function runPublicOnlyUpdates(
  ids: readonly string[], getRow: (id: string) => SaveRow | undefined,
  updatePublic: (row: SaveRow & { savedId: string }) => Promise<void>, updateStatus: UpdateStatus,
): Promise<void> {
  for (const id of ids) {
    const row = getRow(id);
    if (!row?.publicOnly || !row.savedId || row.upload === 'done') continue;
    updateStatus(id, 'upload', 'working');
    try { await updatePublic({ ...row, savedId: row.savedId }); updateStatus(id, 'upload', 'done'); }
    catch (error) { updateStatus(id, 'upload', 'failed', undefined, error); }
  }
}

// 앨범만 저장: 공개 여부만 바뀐 장은 갱신만, 나머지는 렌더·업로드한다.
export async function runAlbumSaveQueue(
  ids: readonly string[], getRow: (id: string) => SaveRow | undefined,
  prepare: (photo: SavePhoto) => Promise<PreparedSave>, upload: (prepared: PreparedSave) => Promise<void>,
  updatePublic: (row: SaveRow & { savedId: string }) => Promise<void>, updateStatus: UpdateStatus,
): Promise<void> {
  await runPublicOnlyUpdates(ids, getRow, updatePublic, updateStatus);
  await runAlbumOnlyQueue(ids.filter((id) => !getRow(id)?.publicOnly), getRow, prepare, upload, updateStatus);
}

/** 칸이 없는 DB(0004 미적용)에서는 체크박스를 숨기고 모든 사진을 공개로 간주한다. */
export function effectivePublic(publicAvailable: boolean, checked: boolean): boolean {
  return publicAvailable ? checked : true;
}

export function publicCheckboxDisabled(targets: SaveTargets, busy: boolean): boolean {
  return busy || !targets.album;
}

function targetsDone(rows: readonly SaveRow[], album: boolean): number {
  return rows.filter((row) => album ? row.render === 'done' && row.upload === 'done' : row.render === 'failed' || row.render === 'done').length;
}

export function BatchStatusList({ rows, albumOnly = false, streaming = false, album = false }: { rows: SaveRow[]; albumOnly?: boolean; streaming?: boolean; album?: boolean }) {
  const readyCount = rows.filter((row) => row.prepared || row.upload !== 'waiting').length;
  const doneCount = rows.filter((row) => row.render === 'done' || row.render === 'failed').length;
  const uploadStarted = rows.some((row) => row.upload !== 'waiting');
  const uploadDone = rows.filter((row) => row.upload === 'done' || row.upload === 'failed').length;
  const rendering = rows.some((row) => row.render === 'waiting' || row.render === 'working');
  const albumOnlyDone = rows.filter((row) => row.render === 'failed' || row.upload === 'done' || row.upload === 'failed').length;
  return <div className="batch-status">
    <p role="status" aria-live="polite">{albumOnly ? `앨범 처리 ${albumOnlyDone}/${rows.length}` : streaming ? `${targetsDone(rows, album)}/${rows.length}` : uploadStarted && !rendering ? `앨범 처리 ${uploadDone}/${readyCount}` : `${doneCount}/${rows.length}`}</p>
    <ol>{rows.map((row) => <li key={row.photo.id}>
      <span className="batch-photo-name">{row.photo.name}{(row.renderError || row.uploadError) && <span className="batch-error">{row.renderError || row.uploadError}</span>}</span>
      <span>{renderLabel[row.render]}{uploadStarted && (row.prepared || row.upload !== 'waiting') ? ` · 앨범 ${uploadLabel[row.upload]}` : ''}</span>
    </li>)}</ol>
  </div>;
}

export function SavePopover({ disabled, photos, overwrite, prepare, upload: uploadPhoto, updatePublic: updatePhotoPublic, publicAvailable, onOpenChange, onAlbumComplete, onError }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState('');
  const [rows, setRows] = useState<SaveRow[]>([]);
  const [shareCancelled, setShareCancelled] = useState(false);
  const [targets, setTargets] = useState<SaveTargets>(DEFAULT_SAVE_TARGETS);
  const [platform, setPlatform] = useState<ExportPlatform>('desktop');
  // Android 공유: 공유를 마친 장 수와 지금 공유할 준비가 된 파일(같은 클릭에서 share를 부르기 위해 미리 만든다)
  const [androidShared, setAndroidShared] = useState<ReadonlySet<string>>(() => new Set());
  const [androidFiles, setAndroidFiles] = useState<{ ids: string[]; files: File[] } | null>(null);
  // 묶음 준비 중 렌더에 실패한 장 수(안내용, 그 장은 다음 묶음에서 다시 시도)
  const [androidFailed, setAndroidFailed] = useState(0);
  const androidSharedRef = useRef<ReadonlySet<string>>(new Set());
  const androidFilesRef = useRef<{ ids: string[]; files: File[] } | null>(null);
  const [sharing, setSharing] = useState(false);
  const [shareMode, setShareMode] = useState(false);
  const [isPublic, setIsPublic] = useState(true);
  const publicRef = useRef(true);
  const rowsRef = useRef<SaveRow[]>([]);
  const busyRef = useRef(false);
  const generation = useRef(0);
  const loadedTargets = useRef(false);
  const reportedError = useRef<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<() => void>(() => {});

  // 저장 시점의 공개 체크값을 함께 넘기고, 끝나면 그 장에 실제로 저장된 id·공개 값을 기록한다
  const currentPublic = () => effectivePublic(publicAvailable, publicRef.current);
  async function upload(prepared: PreparedSave) {
    const value = currentPublic();
    const albumId = await uploadPhoto(prepared, value);
    // 기억값은 새 사진을 저장하는 데 성공했을 때만 쓴다(새 사진 기본값용)
    if (!prepared.photo.albumId) writePublicChoice(value);
    updateRows((current) => recordSavedPublic(current, prepared.photo.id, albumId, value));
  }
  async function updatePublic(row: SaveRow & { savedId: string }) {
    const value = currentPublic();
    try { await updatePhotoPublic(row.photo.id, row.savedId, value); }
    catch (error) { updateRows((current) => forgetSavedPublic(current, row.photo.id)); throw error; }
    updateRows((current) => recordSavedPublic(current, row.photo.id, row.savedId, value));
  }

  useEffect(() => () => { generation.current += 1; }, []);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      const target = event.target as Node | null;
      if (!busyRef.current && target && !rootRef.current?.contains(target) && !contentRef.current?.contains(target)) closeRef.current();
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault(); event.stopPropagation();
      if (!busyRef.current) closeRef.current();
    }
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', escape, true); };
  }, [open]);
  function updateRows(change: (current: SaveRow[]) => SaveRow[]) {
    rowsRef.current = change(rowsRef.current);
    setRows(rowsRef.current);
  }
  function updateStatus(id: string, operation: Operation, status: BatchStatus, result?: PreparedSave, error?: unknown, releasePrepared = false) {
    updateRows((current) => current.map((row) => row.photo.id === id
      ? { ...updateSaveRow(row, operation, status, error, releasePrepared), ...(result ? { prepared: result } : {}) } : row));
    const firstError = firstSaveError(rowsRef.current);
    if (firstError !== reportedError.current) {
      reportedError.current = firstError;
      onError(firstError ? new Error(firstError) : null);
    }
  }
  function setWorking(value: boolean, label = '') {
    busyRef.current = value; setBusy(value); setPhase(label);
  }
  async function renderRows(selected: SaveRow[], current: number) {
    setWorking(true, '이미지 만드는 중...');
    await runSequential(selected, (row) => prepare(row.photo), (row, status, result, error) => {
      if (generation.current === current) updateStatus(row.photo.id, 'render', status, result, error);
    });
    if (generation.current === current) setWorking(false);
  }
  function changeOpen(next: boolean) {
    if (!next && busyRef.current) return;
    const current = ++generation.current;
    setOpen(next); onOpenChange(next); setShareCancelled(false); reportedError.current = null;
    setAndroidShare(new Set(), null); setAndroidFailed(0); setSharing(false);
    if (!next) { updateRows(() => []); setWorking(false); return; }
    const selectedTargets = loadedTargets.current ? targets : readSaveTargets();
    if (!loadedTargets.current) { setTargets(selectedTargets); loadedTargets.current = true; }
    const nextPublic = effectivePublic(publicAvailable, openingPublicChoice(photos, readPublicChoice));
    publicRef.current = nextPublic; setIsPublic(nextPublic);
    const nextPlatform = currentExportPlatform();
    setPlatform(nextPlatform);
    const nextShareMode = shouldPreRenderForShare(nextPlatform);
    setShareMode(nextShareMode);
    const initial = openSaveRows(photos, selectedTargets, nextPublic);
    updateRows(() => initial);
    requestAnimationFrame(() => { if (generation.current === current) rootRef.current?.scrollIntoView({ block: 'nearest' }); });
    const preRender = rowsToPreRender(initial, selectedTargets, nextShareMode);
    if (preRender.length) void renderRows(preRender, current);
  }
  useEffect(() => { closeRef.current = () => changeOpen(false); });
  function setAndroidShare(shared: ReadonlySet<string>, files: { ids: string[]; files: File[] } | null) {
    androidSharedRef.current = shared; setAndroidShared(shared);
    androidFilesRef.current = files; setAndroidFiles(files);
  }
  // Android: 다음 묶음을 렌더해 파일로 들고 있는다. 실패한 장은 빼고 알리며, 공유된 것으로 치지 않아 다음에 다시 시도한다. 공유는 다음 클릭에서 한다.
  function prepareAndroidShare() {
    if (busyRef.current || androidFilesRef.current) return;
    const current = generation.current;
    const allIds = rowsRef.current.map((row) => row.photo.id);
    const nextIds = new Set(nextAndroidShareIds(allIds, androidSharedRef.current));
    if (!nextIds.size) return;
    const names = uniqueExportNames(rowsRef.current.map((row) => row.photo.name));
    const chunk = rowsRef.current.map((row, index) => ({ row, name: names[index] })).filter(({ row }) => nextIds.has(row.photo.id));
    setShareCancelled(false); setAndroidFailed(0);
    setWorking(true, `이미지 만드는 중 (0/${chunk.length})`);
    void (async () => {
      const ready: { ids: string[]; files: File[] } = { ids: [], files: [] };
      let failed = 0;
      for (const [index, { row, name }] of chunk.entries()) {
        if (generation.current !== current) return;
        try {
          ready.files.push(new File([(await prepare(row.photo)).images.rendered], name, { type: 'image/jpeg' }));
          ready.ids.push(row.photo.id);
        } catch (error) {
          failed++;
          if (generation.current === current) onError(new Error(saveFailureMessage(error, 'render')));
        }
        if (generation.current === current) setPhase(`이미지 만드는 중 (${index + 1}/${chunk.length})`);
      }
      if (generation.current !== current) return;
      setAndroidFailed(failed);
      // 모두 실패하면 준비된 파일 없이 둔다('공유'를 다시 누르면 같은 장을 다시 시도)
      if (ready.files.length) setAndroidShare(androidSharedRef.current, ready);
    })().finally(() => { if (generation.current === current) setWorking(false); });
  }
  function shareAndroid() {
    const prepared = androidFilesRef.current;
    if (!prepared || busyRef.current) return;
    const { files } = prepared;
    const current = generation.current;
    // 공유(또는 폴백 다운로드)를 마친 장만 공유된 것으로 기록한다
    const done = () => { if (generation.current === current) { setAndroidShare(new Set([...androidSharedRef.current, ...prepared.ids]), null); setAndroidFailed(0); } };
    const download = () => downloadFilesSequentially(files.map((file) => ({ blob: file, name: file.name })), () => generation.current === current);
    setShareCancelled(false);
    let result: Promise<void>;
    if (!canShareFiles(files)) result = download();
    else {
      try {
        // 클릭과 같은 호출 스택에서, 어떤 await보다 먼저 호출한다
        result = navigator.share({ files }).catch((error: unknown) => {
          if (isAbortError(error)) { if (generation.current === current) setShareCancelled(true); throw error; }
          return download();
        });
      } catch { result = download(); }
    }
    setSharing(true);
    void result.then(done, () => { /* 취소: 같은 묶음을 다시 공유할 수 있게 둔다 */ })
      .finally(() => { if (generation.current === current) setSharing(false); });
  }
  function changeTarget(key: keyof SaveTargets, value: boolean) {
    const next = { ...targets, [key]: value };
    setTargets(next); writeSaveTargets(next);
    if (!next.file && next.album) {
      updateRows((current) => current.map((row) => row.prepared
        ? { ...row, prepared: undefined, render: row.upload !== 'done' && row.render === 'done' ? 'waiting' : row.render } : row));
    }
    if (key === 'file' && value) {
      if (!shareMode) updateRows((current) => current.map((row) => !row.exported && row.render === 'done' ? { ...row, render: 'waiting' } : row));
      const missing = rowsToPreRender(rowsRef.current, next, shareMode);
      if (missing.length) void renderRows(missing, generation.current);
    }
  }
  function changePublic(value: boolean) {
    if (busyRef.current) return;
    publicRef.current = value; setIsPublic(value);
    updateRows((current) => rowsForPublicChange(current, value));
  }
  function saveAlbumOnly(ids: string[]) {
    if (busyRef.current) return;
    const current = generation.current;
    setShareCancelled(false);
    setWorking(true, '앨범에 저장 중...');
    void runAlbumSaveQueue(ids, (id) => rowsRef.current.find((row) => row.photo.id === id), prepare, upload, updatePublic,
      (...args) => { if (generation.current === current) updateStatus(...args); }).then(() => {
      if (generation.current !== current) return;
      if (shouldCloseEditorAfterSave(targets, 'skipped', rowsRef.current, currentPublic())) {
        setWorking(false); changeOpen(false); onAlbumComplete(); return;
      }
      setWorking(false);
    });
  }
  function saveFiles(ids: string[]) {
    if (busyRef.current) return;
    const current = generation.current;
    const isActive = () => generation.current === current;
    const names = uniqueExportNames(rowsRef.current.map((row) => row.photo.name));
    const nameById = new Map(rowsRef.current.map((row, index) => [row.photo.id, names[index]]));
    const needsFile = ids.some((id) => !rowsRef.current.find((row) => row.photo.id === id)?.exported);
    setShareCancelled(false);
    setWorking(true, '이미지 만드는 중...');
    void (async () => {
      const output = needsFile ? await createFileOutput(rowsRef.current.length, isActive) : null;
      try {
        if (!isActive()) return;
        const added = await runFileQueue(ids, (id) => rowsRef.current.find((row) => row.photo.id === id), prepare, upload,
          async (id, prepared) => {
            const name = nameById.get(id)!;
            await output!.add(name, prepared.images.rendered);
          }, targets, (...args) => { if (isActive()) updateStatus(...args); }, isActive);
        if (!isActive()) return;
        await output?.finish(() => { if (generation.current === current) setPhase('압축 마무리 중...'); });
        if (!isActive()) return;
        if (targets.album) await runPublicOnlyUpdates(ids, (id) => rowsRef.current.find((row) => row.photo.id === id), updatePublic, (...args) => { if (isActive()) updateStatus(...args); });
        if (generation.current === current && added.length) {
          const exported = new Set(added);
          updateRows((all) => all.map((row) => exported.has(row.photo.id) ? { ...row, exported: true } : row));
        }
        if (generation.current !== current) return;
        if (shouldCloseEditorAfterSave(targets, 'downloaded', rowsRef.current, currentPublic())) {
          setWorking(false); changeOpen(false); onAlbumComplete(); return;
        }
        if (shouldCloseFilePopover(targets, 'downloaded', rowsRef.current)) {
          setWorking(false); changeOpen(false); return;
        }
      } finally { output?.dispose(); }
    })().catch((error) => { if (generation.current === current) onError(error); })
      .finally(() => { if (generation.current === current) setWorking(false); });
  }
  function complete() {
    if (busyRef.current) return;
    const current = generation.current;
    const ready = readyToSave(rowsRef.current, targets, shareMode);
    if (!canCompleteSave(targets, false, ready)) return;
    if (targets.album && !targets.file) {
      saveAlbumOnly(rowsRef.current.filter((row) => row.upload !== 'done').map((row) => row.photo.id));
      return;
    }
    if (targets.file && !shareMode) {
      saveFiles(rowsRef.current.filter((row) => !row.exported || (targets.album && row.upload !== 'done')).map((row) => row.photo.id));
      return;
    }
    const pendingUploadIds = rowsRef.current.filter((row) => hasPrepared(row) && row.upload !== 'done' && !row.publicOnly).map((row) => row.photo.id);
    const publicOnlyIds = targets.album ? rowsRef.current.filter((row) => row.publicOnly && row.upload !== 'done').map((row) => row.photo.id) : [];
    // 한 번에 공유하는 장은 최대 10장(남은 장은 다음 클릭에서)
    const pendingExport = targets.file ? rowsRef.current.filter(hasPrepared).filter((row) => !row.exported).slice(0, SHARE_CHUNK_SIZE) : [];
    const bundle = pendingExport.length
      ? createExportBundle(pendingExport.map((row) => ({ name: row.photo.name, blob: row.prepared.images.rendered }))) : null;
    setShareCancelled(false);
    setWorking(true, targets.album ? '앨범에 저장 중...' : '내보내는 중...');
    const pendingIds = new Set(pendingExport.map((row) => row.photo.id));
    const uploadingIds = new Set(pendingUploadIds);
    if (targets.file) updateRows((all) => all.map((row) => pendingIds.has(row.photo.id) ? { ...row, exported: true } : row));
    pendingExport.length = 0;
    let uploadPending = targets.album;
    // File을 만든 직후 같은 클릭 호출 스택에서 share를 호출하고, 그 다음 업로드를 시작한다.
    const { exportResult, albumResult } = startBatchSave({ ...targets, file: Boolean(bundle) }, bundle, () =>
      runSequential(pendingUploadIds, (id) => {
        const row = rowsRef.current.find((item) => item.photo.id === id);
        if (!row || !hasPrepared(row)) throw new Error('저장할 이미지를 찾을 수 없습니다.');
        return upload(row.prepared);
      }, (id, status, _result, error) => {
        if (generation.current === current) updateStatus(id, 'upload', status, undefined, error, true);
      }), () => { if (generation.current === current) setPhase('압축 마무리 중...'); }, platform, () => generation.current === current);
    void Promise.all([
      exportResult.then((result) => {
        if (result === 'cancelled') {
          updateRows((all) => restoreCancelledExports(all, pendingIds));
          setShareCancelled(true);
        } else updateRows((all) => releaseSharedPrepared(all, pendingIds, uploadingIds));
        return result;
      }, (error) => {
        onError(error);
        updateRows((all) => restoreCancelledExports(all, pendingIds));
        return 'failed' as const;
      }).finally(() => { if (generation.current === current && uploadPending) setPhase('앨범에 저장 중...'); }),
      (albumResult ?? Promise.resolve([])).finally(() => { uploadPending = false; }),
      // 공유 호출 뒤에 시작해 사용자 제스처를 깨지 않는다
      runPublicOnlyUpdates(publicOnlyIds, (id) => rowsRef.current.find((row) => row.photo.id === id), updatePublic, (...args) => { if (generation.current === current) updateStatus(...args); }),
    ]).then(([result]) => {
      if (generation.current !== current) return;
      if (shouldCloseEditorAfterSave(targets, result, rowsRef.current, currentPublic())) {
        setWorking(false); changeOpen(false); onAlbumComplete(); return;
      }
      if (shouldCloseFilePopover(targets, result, rowsRef.current)) {
        setWorking(false); changeOpen(false); return;
      }
      setWorking(false);
      const missing = rowsToPreRender(rowsRef.current, targets, shareMode).filter((row) => row.render !== 'failed');
      if (missing.length) void renderRows(missing, current);
    });
  }
  const hasRenderFailure = rows.some((row) => row.render === 'failed');
  const hasUploadFailure = rows.some((row) => row.upload === 'failed');
  const albumOnly = targets.album && !targets.file;
  const ready = readyToSave(rows, targets, shareMode);
  // Android만: 파일 공유를 지원하면 '공유' 버튼(저장 대상 체크와 무관)
  const androidLabel = platform === 'android' && hasFileShare() ? androidShareLabel(rows.map((row) => row.photo.id), androidShared, androidFiles?.files.length ?? null) : null;

  return <div ref={rootRef}><Popover label="저장" placement="above" alignment="end" width={340} isEnabled={!disabled || open} isOpen={open} onOpenChange={changeOpen} hasLightDismiss={false} hasEscapeDismiss={false} closeButtonLabel="닫기" content={<div ref={contentRef}><VStack className="save-options" gap={3}>
    <CheckboxInput label={overwrite ? '앨범에 덮어쓰기' : '앨범에 저장하기'} value={targets.album} isDisabled={busy} onChange={(value) => changeTarget('album', value)} />
    {publicAvailable && <CheckboxInput label="공개" value={isPublic} isDisabled={publicCheckboxDisabled(targets, busy)} onChange={changePublic} />}
    <CheckboxInput label="파일로 내보내기" value={targets.file} isDisabled={busy} onChange={(value) => changeTarget('file', value)} />
    {shareMode && targets.file && rows.length > SHARE_CHUNK_SIZE && <Text as="p">{`${SHARE_CHUNK_SIZE}장씩 나눠 공유합니다.`}</Text>}
    <BatchStatusList rows={rows} albumOnly={albumOnly} streaming={targets.file && !shareMode} album={targets.album} />
    {busy && <div><Spinner size="sm" label={phase} /></div>}
    {shareCancelled && <Text as="p">공유가 취소됐습니다.</Text>}
    {hasRenderFailure && !albumOnly && <Text as="p">실패한 장을 제외한 성공한 장만 처리합니다.</Text>}
    {albumOnly && (hasRenderFailure || hasUploadFailure) && <ActionButton label="실패한 장 다시 시도" isDisabled={busy} onClick={() => saveAlbumOnly(rowsRef.current.filter((row) => row.upload !== 'done' && (row.render === 'failed' || row.upload === 'failed' || row.publicOnly)).map((row) => row.photo.id))} />}
    {!albumOnly && hasRenderFailure && <ActionButton label="실패한 장 다시 시도" isDisabled={busy} onClick={() => { const failed = rowsRef.current.filter((row) => row.render === 'failed'); if (shareMode) void renderRows(failed, generation.current); else saveFiles(failed.map((row) => row.photo.id)); }} />}
    {!albumOnly && hasUploadFailure && <ActionButton label="실패한 앨범 저장 다시 시도" isDisabled={busy} onClick={complete} />}
    {androidFailed > 0 && <Text as="p">{`${androidFailed}장을 준비하지 못했습니다.`}</Text>}
    {androidLabel && <ActionButton label={androidLabel} isDisabled={busy || sharing} onClick={androidFiles ? shareAndroid : prepareAndroidShare} />}
    <ActionButton label={completeButtonLabel(rows, targets, shareMode)} variant="primary" isDisabled={!canCompleteSave(targets, busy || sharing, ready)} onClick={complete} />
  </VStack></div>}>
    <ActionButton label="저장" variant="primary" size="lg" isDisabled={disabled && !open} />
  </Popover></div>;
}
