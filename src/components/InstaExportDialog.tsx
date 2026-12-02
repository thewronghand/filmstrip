'use client';

import { Banner } from '@astryxdesign/core/Banner';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Spinner } from '@astryxdesign/core/Spinner';
import { useEffect, useRef, useState } from 'react';
import { ActionButton } from '@/components/ActionButton';
import { fetchAlbumFile, sharePreparedPhoto, type AlbumItem, type PreparedShare } from '@/lib/album-gallery';
import { createFileOutput } from '@/lib/batch-export';
import { describeError } from '@/lib/errors';
import { afterShareOutcome, bulkExportActions, canShareFiles, downloadFilesSequentially, isAbortError, SHARE_CHUNK_SIZE, type ExportPlatform } from '@/lib/export-platform';
import { collectInstaFiles, createRenderLock, INSTA_PREVIEW_MAX_SIDE, INSTA_RATIOS, instaActionLabel, instaFailureNotice, instaFilename, instaPixelLimit, instaSizeText, instaZipFilename, readInstaSettings, renderInstaPad, writeInstaSettings, type InstaEntry, type InstaPadColor, type InstaRatio, type InstaSettings } from '@/lib/insta-pad';

interface Props {
  items: readonly AlbumItem[];
  /** 장별 기본 파일명(items와 같은 순서, 서로 겹치지 않음) */
  names: readonly string[];
  platform: ExportPlatform;
  fileShare: boolean;
  onClose: () => void;
}

interface PreviewKey { id: string; ratio: InstaRatio; color: InstaPadColor }
/** 미리보기는 줄인 해상도라 내보내기에 다시 쓰지 않는다. width·height는 실제 내보낼 크기. */
interface Preview extends PreviewKey { url: string; width: number; height: number; scaled: boolean }

function sameKey(a: PreviewKey | null, b: PreviewKey | null): boolean {
  return Boolean(a && b && a.id === b.id && a.ratio === b.ratio && a.color === b.color);
}

export function InstaExportDialog({ items, names, platform, fileShare, onClose }: Props) {
  const [settings, setSettings] = useState<InstaSettings>(readInstaSettings);
  const [index, setIndex] = useState(0);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [busyLabel, setBusyLabel] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [scaledAny, setScaledAny] = useState(false);
  const [prepared, setPrepared] = useState<PreparedShare | null>(null);
  const [sharing, setSharing] = useState(false);
  const [shareCancelled, setShareCancelled] = useState(false);
  // 몇 번째 공유 묶음인지(0이면 첫 묶음)
  const [chunkIndex, setChunkIndex] = useState(0);
  // 지금 준비된 묶음 뒤에 남은 장(10장 단위로 하나씩 준비·공유)
  const queue = useRef<InstaEntry[] | null>(null);
  // 최근 미리보기(URL 정리용)와 원본 한 장만 들고 있는다
  const previewRef = useRef<Preview | null>(null);
  const sourceRef = useRef<{ id: string; blob: Blob } | null>(null);
  const controller = useRef<AbortController | null>(null);
  // 렌더는 한 번에 하나. 미리보기는 가장 최근 요청 하나만 기다리고, 내보내기 중에는 시작하지 않는다
  const [renderLock] = useState(createRenderLock);
  const wantedPreview = useRef<PreviewKey | null>(null);
  const failedPreview = useRef<PreviewKey | null>(null);
  const previewRunning = useRef(false);
  const previewAbort = useRef<{ key: PreviewKey; controller: AbortController } | null>(null);
  const exporting = useRef(false);
  const mounted = useRef(true);
  const busy = Boolean(busyLabel);
  const current = items[index];
  const entries: InstaEntry[] = items.map((item, i) => ({ id: item.id, name: instaFilename(names[i], settings.ratio) }));
  const byId = new Map(items.map((item, i) => [item.id, { item, name: names[i] }]));
  const actions = bulkExportActions(platform, fileShare);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      controller.current?.abort();
      previewAbort.current?.controller.abort();
      if (previewRef.current) URL.revokeObjectURL(previewRef.current.url);
      previewRef.current = null; sourceRef.current = null;
    };
  }, []);

  async function loadSource(id: string, signal?: AbortSignal): Promise<Blob> {
    if (sourceRef.current?.id === id) return sourceRef.current.blob;
    const entry = byId.get(id);
    if (!entry) throw new Error('앨범 사진을 찾을 수 없습니다.');
    return fetchAlbumFile(entry.item, entry.name, signal);
  }

  // 미리보기: 내보내기와 같은 renderInstaPad로, 긴 변만 줄여 그린다
  async function pumpPreview() {
    if (previewRunning.current) return;
    previewRunning.current = true;
    try {
      while (mounted.current && !exporting.current) {
        const key = wantedPreview.current;
        // 실패한 장이 아니면 지난 실패 배너를 지운다(이미 그려 둔 장으로 돌아와 바로 끝나는 경우 포함)
        if (key && !sameKey(failedPreview.current, key)) setPreviewError('');
        if (!key || sameKey(previewRef.current, key) || sameKey(failedPreview.current, key)) return;
        const abort = new AbortController();
        previewAbort.current = { key, controller: abort };
        setPreviewError('');
        try {
          const source = await loadSource(key.id, abort.signal);
          sourceRef.current = { id: key.id, blob: source };
          const result = await renderLock(() => renderInstaPad(source, key, { limit: instaPixelLimit(platform), outputMaxSide: INSTA_PREVIEW_MAX_SIDE, signal: abort.signal }));
          // StrictMode 이중 마운트처럼 정리(abort) 뒤 다시 마운트됐으면 최신 요청으로 이어 그린다
          if (!mounted.current) return;
          if (abort.signal.aborted) continue;
          // 기다리는 사이 요청이 바뀌었으면 버리고 최신 요청을 그린다
          if (!sameKey(wantedPreview.current, key)) continue;
          const next: Preview = { ...key, url: URL.createObjectURL(result.blob), width: result.width, height: result.height, scaled: result.scaled };
          if (previewRef.current) URL.revokeObjectURL(previewRef.current.url);
          previewRef.current = next;
          setPreview(next); setPreviewError('');
        } catch (failure) {
          if (!mounted.current) return;
          if (abort.signal.aborted || !sameKey(wantedPreview.current, key)) continue;
          failedPreview.current = key;
          setPreviewError(describeError(failure, '미리보기를 만들지 못했습니다.'));
          return;
        } finally {
          if (previewAbort.current?.controller === abort) previewAbort.current = null;
        }
      }
    } finally { previewRunning.current = false; }
  }

  useEffect(() => {
    if (!current) return;
    const key = { id: current.id, ratio: settings.ratio, color: settings.color };
    wantedPreview.current = key;
    // 다른 장·설정으로 넘어가면 지난 실패 표시를 지운다(돌아오면 다시 시도)
    if (!sameKey(failedPreview.current, key)) failedPreview.current = null;
    // 진행 중인 미리보기가 지난 요청이면 끊고, 루프가 최신 요청으로 이어 그린다
    const inFlight = previewAbort.current;
    if (inFlight && !sameKey(inFlight.key, key)) inFlight.controller.abort();
    void pumpPreview();
    // 내보내기가 끝나면(busy 해제) 밀린 미리보기를 이어서 그린다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, settings, busy]);

  function retryPreview() {
    failedPreview.current = null; setPreviewError('');
    void pumpPreview();
  }

  // 내보내기는 항상 원본 해상도로, 한 장씩
  async function makeFile(entry: InstaEntry, signal: AbortSignal): Promise<Blob> {
    const source = await loadSource(entry.id, signal);
    const result = await renderLock(() => renderInstaPad(source, settings, { limit: instaPixelLimit(platform), signal }));
    if (result.scaled && mounted.current) setScaledAny(true);
    return result.blob;
  }

  function clearPrepared() { setPrepared(null); queue.current = null; setShareCancelled(false); }

  function changeSettings(next: InstaSettings) {
    // 준비된 공유 묶음은 이전 설정으로 만든 것이라 버린다
    clearPrepared(); setNotice(null); setScaledAny(false);
    setSettings(next); writeInstaSettings(next);
  }

  async function run(label: string, action: (signal: AbortSignal) => Promise<void>) {
    const abort = new AbortController();
    controller.current = abort;
    exporting.current = true;
    setBusyLabel(label); setError(''); setNotice(null);
    try { await action(abort.signal); }
    catch (failure) { if (mounted.current && !isAbortError(failure)) setError(describeError(failure, '이미지를 내보내지 못했습니다.')); }
    finally {
      exporting.current = false;
      if (mounted.current) setBusyLabel('');
      if (controller.current === abort) controller.current = null;
    }
  }

  // 데스크톱: 1장 JPEG·여러 장 ZIP, 폰: JPEG를 한 장씩 받는다(기존 파일 출력 경로)
  function download() {
    clearPrepared();
    void run(`만드는 중 (0/${entries.length})`, async (signal) => {
      const isActive = () => mounted.current && !signal.aborted;
      const output = await createFileOutput(entries.length, isActive, platform, instaZipFilename());
      let failed = 0;
      try {
        for (const [i, entry] of entries.entries()) {
          try { await output.add(entry.name, await makeFile(entry, signal)); }
          catch (failure) { if (signal.aborted) throw failure; failed++; }
          if (mounted.current) setBusyLabel(`만드는 중 (${i + 1}/${entries.length})`);
        }
        if (failed === entries.length) throw new Error('이미지를 만들지 못했습니다.');
        await output.finish(() => { if (mounted.current) setBusyLabel('압축 중...'); });
      } finally { output.dispose(); }
      if (mounted.current) setNotice(instaFailureNotice(failed));
    });
  }

  // 공유: 묶음(10장)을 미리 만들어 두고, '공유' 클릭 안에서 공유한다
  function prepareChunk(rest: InstaEntry[], startIndex: number) {
    clearPrepared();
    void run('만드는 중...', async (signal) => {
      let pending = rest;
      let failed = 0;
      while (pending.length) {
        const chunk = pending.slice(0, SHARE_CHUNK_SIZE);
        pending = pending.slice(SHARE_CHUNK_SIZE);
        if (mounted.current) setBusyLabel(`만드는 중 (0/${chunk.length})`);
        const result = await collectInstaFiles(chunk, (entry) => makeFile(entry, signal), signal, (done) => { if (mounted.current) setBusyLabel(`만드는 중 (${done}/${chunk.length})`); });
        if (!mounted.current || signal.aborted) return;
        failed += result.failed;
        if (!result.files.length) continue;
        if (canShareFiles(result.files)) {
          // 실제로 공유 준비된 묶음 기준으로 센다(전부 실패한 묶음은 세지 않음)
          setChunkIndex(startIndex);
          setPrepared({ kind: 'share', photoIds: result.ids, files: result.files });
          queue.current = pending.length ? pending : null;
          setNotice(instaFailureNotice(failed));
          return;
        }
        // 파일 공유를 못 하면 이 묶음은 JPEG로 받고 다음 묶음으로 넘어간다
        await downloadFilesSequentially(result.files.map((file) => ({ blob: file, name: file.name })), () => mounted.current && !signal.aborted);
      }
      if (startIndex === 0 && failed === entries.length) throw new Error('이미지를 만들지 못했습니다.');
      if (mounted.current) setNotice(instaFailureNotice(failed));
    });
  }

  function shareNow() {
    if (!prepared || sharing) return;
    const rest = queue.current;
    const nextIndex = chunkIndex + 1;
    setShareCancelled(false);
    let result: Promise<'shared' | 'downloaded' | 'cancelled'>;
    // 클릭 처리 중 동기적으로 공유를 부른다
    try { result = sharePreparedPhoto(prepared, () => mounted.current); }
    catch (failure) { setError(describeError(failure, '이미지를 내보내지 못했습니다.')); clearPrepared(); return; }
    setSharing(true);
    void result.then((outcome) => outcome, (failure) => { if (mounted.current) setError(describeError(failure, '이미지를 내보내지 못했습니다.')); return 'failed' as const; })
      .then((outcome) => {
        if (!mounted.current) return;
        setSharing(false);
        const next = afterShareOutcome(outcome, Boolean(rest));
        if (next === 'keep') { setShareCancelled(true); return; }
        clearPrepared();
        if (next === 'next' && rest) prepareChunk(rest, nextIndex);
      });
  }

  const locked = busy || sharing;
  const shownPreview = current && sameKey(preview, { id: current.id, ratio: settings.ratio, color: settings.color }) ? preview : null;
  const status = busy ? <Spinner label={busyLabel} />
    : sharing ? <span>공유 중...</span>
    : shareCancelled ? <span>공유가 취소됐습니다.</span>
    : prepared ? <span>{chunkIndex > 0 ? `다음 ${prepared.files.length}장을 공유할 준비가 됐습니다.` : prepared.files.length > 1 ? `${prepared.files.length}장을 공유할 준비가 됐습니다.` : '사진을 공유할 준비가 됐습니다.'}{notice ? ` ${notice}` : ''}</span>
    : notice ? <span>{notice}</span> : null;

  return <Dialog isOpen onOpenChange={(open) => { if (!open) onClose(); }} width="min(760px, 100dvw)" maxHeight="96dvh" purpose="info">
    <DialogHeader title="인스타용" onOpenChange={(open) => { if (!open) onClose(); }} />
    <div role="status" aria-live="polite">{(error || previewError) && <Banner status="error" title={error || previewError} container="section" />}</div>
    <div className="insta-controls">
      <SegmentedControl label="비율" size="lg" layout="fill" value={settings.ratio} isDisabled={locked} onChange={(value) => { const ratio = INSTA_RATIOS.find((item) => item.value === value)?.value; if (ratio) changeSettings({ ...settings, ratio }); }}>
        {INSTA_RATIOS.map((item) => <SegmentedControlItem key={item.value} value={item.value} label={item.value} />)}
      </SegmentedControl>
      <SegmentedControl label="여백 색" size="lg" layout="fill" value={settings.color} isDisabled={locked} onChange={(value) => { if (value === 'white' || value === 'black') changeSettings({ ...settings, color: value }); }}>
        <SegmentedControlItem value="white" label="흰색" />
        <SegmentedControlItem value="black" label="검은색" />
      </SegmentedControl>
    </div>
    <div className="insta-preview">
      {shownPreview ? <img src={shownPreview.url} alt={`미리보기: ${entries[index]?.name ?? ''}`} />
        : previewError ? <div className="insta-preview-retry"><ActionButton label="다시 시도" onClick={retryPreview} /></div>
        : <Skeleton width="100%" height="100%" />}
    </div>
    <div className="insta-meta">
      {items.length > 1 && <span className="insta-pager">
        <ActionButton label="이전" variant="ghost" isDisabled={locked || index === 0} onClick={() => setIndex((value) => Math.max(0, value - 1))} />
        <span>{index + 1} / {items.length}</span>
        <ActionButton label="다음" variant="ghost" isDisabled={locked || index >= items.length - 1} onClick={() => setIndex((value) => Math.min(items.length - 1, value + 1))} />
      </span>}
      <span className="insta-size">{shownPreview ? instaSizeText(shownPreview.width, shownPreview.height) : ' '}</span>
    </div>
    {(shownPreview?.scaled || scaledAny) && <p className="insta-note">크기 한도를 넘는 장은 비율을 유지해 줄였습니다.</p>}
    <div className="insta-footer">
      <div role="status" aria-live="polite" className="insta-status">{status}</div>
      <div className="insta-actions">
        {prepared ? <>
          <ActionButton label={instaActionLabel(platform, 'share', chunkIndex > 0 ? prepared.files.length : 0)} variant="primary" isDisabled={sharing} onClick={shareNow} />
          <ActionButton label="취소" isDisabled={sharing} onClick={() => { clearPrepared(); setNotice(null); }} />
        </> : actions.map((action) => <ActionButton key={action} label={instaActionLabel(platform, action)} variant={action === actions[actions.length - 1] ? 'primary' : undefined} isDisabled={locked} onClick={() => { if (action === 'share') prepareChunk(entries, 0); else download(); }} />)}
      </div>
    </div>
  </Dialog>;
}
