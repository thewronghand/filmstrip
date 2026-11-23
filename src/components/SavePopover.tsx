'use client';

import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Popover } from '@astryxdesign/core/Popover';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { useEffect, useRef, useState } from 'react';
import { ActionButton } from '@/components/ActionButton';
import type { AlbumInputs, RenderedAlbumImages } from '@/lib/album';
import { createExportBundle, createFileOutput, isMobileDevice, shouldPreRenderForShare, startBatchSave, uniqueExportNames } from '@/lib/batch-export';
import { runSequential, type BatchStatus } from '@/lib/batch';
import { describeError } from '@/lib/errors';
import { canCompleteSave, DEFAULT_SAVE_TARGETS, readSaveTargets, writeSaveTargets, type ExportResult, type SaveTargets } from '@/lib/save-targets';
import type { EditorSnapshot } from '@/lib/album-gallery';

export interface SavePhoto { id: string; name: string; original: Blob; albumId: string | null; newId: string; albumSaved?: boolean }
export interface PreparedSave {
  photo: SavePhoto;
  images: RenderedAlbumImages;
  width: number;
  height: number;
  inputs: AlbumInputs;
  snapshot: EditorSnapshot;
}
export interface SaveRow { photo: SavePhoto; render: BatchStatus; upload: BatchStatus; prepared?: PreparedSave; exported: boolean; renderError?: string; uploadError?: string }
export function hasPrepared(row: SaveRow): row is SaveRow & { prepared: PreparedSave } { return Boolean(row.prepared); }
interface Props {
  disabled: boolean;
  photos: SavePhoto[];
  overwrite: boolean;
  prepare: (photo: SavePhoto) => Promise<PreparedSave>;
  upload: (prepared: PreparedSave) => Promise<void>;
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
  return photos.map((photo) => ({ photo, render: photo.albumSaved && !targets.file ? 'done' : 'waiting', upload: photo.albumSaved ? 'done' : 'waiting', exported: false }));
}

export function rowsToPreRender(rows: readonly SaveRow[], targets: SaveTargets, shareMode: boolean): SaveRow[] {
  if (!targets.file || !shareMode) return [];
  return rows.filter((row) => !hasPrepared(row) && !(row.exported && (!targets.album || row.upload === 'done')));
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
    if (!row || (row.exported && (!targets.album || row.upload === 'done'))) continue;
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
      if (targets.album && row.upload !== 'done') {
        updateStatus(id, 'upload', 'working');
        try { await upload(prepared); if (isActive()) updateStatus(id, 'upload', 'done', undefined, undefined, true); }
        catch (error) { if (isActive()) updateStatus(id, 'upload', 'failed', undefined, error, true); }
      }
    } finally { prepared = undefined; }
  }
  return added;
}

export function shouldCloseEditorAfterSave(targets: SaveTargets, result: ExportResult | 'failed', rows: readonly SaveRow[]): boolean {
  return targets.album && result !== 'failed' && result !== 'cancelled' && rows.every((row) => row.render === 'done' && row.upload === 'done' && (!targets.file || row.exported));
}

export function restoreCancelledExports(rows: SaveRow[], pendingIds: ReadonlySet<string>): SaveRow[] {
  return rows.map((row) => pendingIds.has(row.photo.id) ? { ...row, exported: false } : row);
}

export function shouldCloseFilePopover(targets: SaveTargets, result: ExportResult | 'failed', rows: readonly SaveRow[]): boolean {
  return !targets.album && result !== 'failed' && result !== 'cancelled' && rows.every((row) => row.render === 'done' && row.exported);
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

export function SavePopover({ disabled, photos, overwrite, prepare, upload, onOpenChange, onAlbumComplete, onError }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState('');
  const [rows, setRows] = useState<SaveRow[]>([]);
  const [shareCancelled, setShareCancelled] = useState(false);
  const [targets, setTargets] = useState<SaveTargets>(DEFAULT_SAVE_TARGETS);
  const [mobile, setMobile] = useState(false);
  const [shareMode, setShareMode] = useState(false);
  const rowsRef = useRef<SaveRow[]>([]);
  const busyRef = useRef(false);
  const generation = useRef(0);
  const loadedTargets = useRef(false);
  const reportedError = useRef<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<() => void>(() => {});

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
    if (!next) { updateRows(() => []); setWorking(false); return; }
    const selectedTargets = loadedTargets.current ? targets : readSaveTargets();
    if (!loadedTargets.current) { setTargets(selectedTargets); loadedTargets.current = true; }
    setMobile(isMobileDevice());
    const nextShareMode = shouldPreRenderForShare(photos.length);
    setShareMode(nextShareMode);
    const initial = initialSaveRows(photos, selectedTargets);
    updateRows(() => initial);
    requestAnimationFrame(() => { if (generation.current === current) rootRef.current?.scrollIntoView({ block: 'nearest' }); });
    const preRender = rowsToPreRender(initial, selectedTargets, nextShareMode);
    if (preRender.length) void renderRows(preRender, current);
  }
  useEffect(() => { closeRef.current = () => changeOpen(false); });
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
  function saveAlbumOnly(ids: string[]) {
    if (busyRef.current) return;
    const current = generation.current;
    setShareCancelled(false);
    setWorking(true, '앨범에 저장 중...');
    void runAlbumOnlyQueue(ids, (id) => rowsRef.current.find((row) => row.photo.id === id), prepare, upload,
      (...args) => { if (generation.current === current) updateStatus(...args); }).then(() => {
      if (generation.current !== current) return;
      if (shouldCloseEditorAfterSave(targets, 'skipped', rowsRef.current)) {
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
        if (generation.current === current && added.length) {
          const exported = new Set(added);
          updateRows((all) => all.map((row) => exported.has(row.photo.id) ? { ...row, exported: true } : row));
        }
        if (generation.current !== current) return;
        if (shouldCloseEditorAfterSave(targets, 'downloaded', rowsRef.current)) {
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
    const pendingUploadIds = rowsRef.current.filter((row) => hasPrepared(row) && row.upload !== 'done').map((row) => row.photo.id);
    const pendingExport = targets.file ? rowsRef.current.filter(hasPrepared).filter((row) => !row.exported) : [];
    const bundle = pendingExport.length
      ? createExportBundle(pendingExport.map((row) => ({ name: row.photo.name, blob: row.prepared.images.rendered }))) : null;
    setShareCancelled(false);
    setWorking(true, targets.album ? '앨범에 저장 중...' : '내보내는 중...');
    if (targets.file) updateRows((all) => all.map((row) => row.prepared ? { ...row, exported: true } : row));
    const pendingIds = new Set(pendingExport.map((row) => row.photo.id));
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
      }), () => { if (generation.current === current) setPhase('압축 마무리 중...'); });
    void Promise.all([
      exportResult.then((result) => {
        if (result === 'cancelled') {
          updateRows((all) => restoreCancelledExports(all, pendingIds));
          setShareCancelled(true);
        }
        return result;
      }, (error) => {
        onError(error);
        updateRows((all) => restoreCancelledExports(all, pendingIds));
        return 'failed' as const;
      }).finally(() => { if (generation.current === current && uploadPending) setPhase('앨범에 저장 중...'); }),
      (albumResult ?? Promise.resolve([])).finally(() => { uploadPending = false; }),
    ]).then(([result]) => {
      if (generation.current !== current) return;
      if (shouldCloseEditorAfterSave(targets, result, rowsRef.current)) {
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

  return <div ref={rootRef}><Popover label="저장" placement="above" alignment="end" width={340} isEnabled={!disabled || open} isOpen={open} onOpenChange={changeOpen} hasLightDismiss={false} hasEscapeDismiss={false} closeButtonLabel="닫기" content={<div ref={contentRef}><VStack className="save-options" gap={3}>
    <CheckboxInput label={overwrite ? '앨범에 덮어쓰기' : '앨범에 저장하기'} value={targets.album} isDisabled={busy} onChange={(value) => changeTarget('album', value)} />
    <CheckboxInput label="파일로 내보내기" value={targets.file} isDisabled={busy} onChange={(value) => changeTarget('file', value)} />
    {mobile && rows.length > 10 && <Text as="p">10장이 넘으면 ZIP으로 받습니다.</Text>}
    <BatchStatusList rows={rows} albumOnly={albumOnly} streaming={targets.file && !shareMode} album={targets.album} />
    {busy && <div><Spinner size="sm" label={phase} /></div>}
    {shareCancelled && <Text as="p">공유가 취소됐습니다.</Text>}
    {hasRenderFailure && !albumOnly && <Text as="p">실패한 장을 제외한 성공한 장만 처리합니다.</Text>}
    {albumOnly && (hasRenderFailure || hasUploadFailure) && <ActionButton label="실패한 장 다시 시도" isDisabled={busy} onClick={() => saveAlbumOnly(rowsRef.current.filter((row) => row.upload !== 'done' && (row.render === 'failed' || row.upload === 'failed')).map((row) => row.photo.id))} />}
    {!albumOnly && hasRenderFailure && <ActionButton label="실패한 장 다시 시도" isDisabled={busy} onClick={() => { const failed = rowsRef.current.filter((row) => row.render === 'failed'); if (shareMode) void renderRows(failed, generation.current); else saveFiles(failed.map((row) => row.photo.id)); }} />}
    {!albumOnly && hasUploadFailure && <ActionButton label="실패한 앨범 저장 다시 시도" isDisabled={busy} onClick={complete} />}
    <ActionButton label="완료" variant="primary" isDisabled={!canCompleteSave(targets, busy, ready)} onClick={complete} />
  </VStack></div>}>
    <ActionButton label="저장" variant="primary" size="lg" isDisabled={disabled && !open} />
  </Popover></div>;
}
