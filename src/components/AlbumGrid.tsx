'use client';

import { ArrowDownTrayIcon, ArrowUpRightIcon, ListBulletIcon, LockClosedIcon, PlusIcon, Squares2X2Icon, TrashIcon } from '@heroicons/react/24/outline';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Spinner } from '@astryxdesign/core/Spinner';
import { TableSelectionToolbar } from '@astryxdesign/core/Table';
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { ActionButton } from '@/components/ActionButton';
import { AlbumDetail } from '@/components/AlbumDetail';
import { AlbumList } from '@/components/AlbumList';
import { CollageGrid } from '@/components/CollageGrid';
import { albumPhotoLabel, deleteAlbumPhoto, initialAlbumPages, prepareAlbumExport, readAlbumItem, readAlbumPage, reduceAlbumPages, sharePreparedPhoto, thumbnailKeysToRequest, type AlbumChange, type AlbumItem, type AlbumPage, type AlbumPages, type AlbumPagesAction, type PreparedShare, updateAlbumPhotoPublic } from '@/lib/album-gallery';
import { bulkDeleteFailureMessage, bulkDownloadNames, deleteSequentially, pruneSelection, readAlbumViewMode, writeAlbumViewMode, type AlbumViewMode } from '@/lib/album-list';
import { backfillAlbumPlaceholder } from '@/lib/album-placeholder';
import { createFileOutput } from '@/lib/batch-export';
import { describeError } from '@/lib/errors';
import { albumPageLayoutPhotos, CREATE_TILE_ID } from '@/lib/layouts/collage';
import type { LayoutPhoto } from '@/lib/layouts/types';
import type { Camera, Film } from '@/lib/models';
import { requestDownloadUrls } from '@/lib/storage';

export interface AlbumGridChange extends AlbumChange { afterId?: string; beforeId?: string }
interface Props { disabled: boolean; createDisabled: boolean; changes: AlbumGridChange[]; onChangeHandled: (sequence: number) => void; onCreate: () => void; onOpen: (item: AlbumItem, thumbnailUrl?: string) => Promise<void>; onDeleted: (id: string) => void; cameras: readonly Camera[]; films: readonly Film[] }

// 저장 알림은 한 장당 한 건만 보내고, 이미 저장된 같은 묶음의 이웃으로 자리를 정한다.
export function albumSaveChange(photos: readonly { id: string }[], saved: ReadonlyMap<string, { id: string }>, photoId: string, id: string, kind: 'insert' | 'update', sequence: number): AlbumGridChange {
  const index = photos.findIndex((photo) => photo.id === photoId);
  let afterId: string | undefined;
  let beforeId: string | undefined;
  for (let i = index - 1; i >= 0 && !afterId; i--) afterId = saved.get(photos[i].id)?.id;
  for (let i = index + 1; i < photos.length && !beforeId; i++) beforeId = saved.get(photos[i].id)?.id;
  return { id, kind, sequence, afterId, beforeId };
}

type OrderedAlbumAction = AlbumPagesAction | { type: 'ordered-save'; item: AlbumItem; change: AlbumGridChange } | { type: 'public'; id: string; isPublic: boolean };
export function reduceOrderedAlbumPages(state: AlbumPages, action: OrderedAlbumAction): AlbumPages {
  // 공개 여부만 바꾸면 자리(updated_at 순서)는 그대로 둔다
  if (action.type === 'public') return { ...state, pages: state.pages.map((page) => page.items.some((item) => item.id === action.id) ? { ...page, items: page.items.map((item) => item.id === action.id ? { ...item, is_public: action.isPublic } : item) } : page) };
  if (action.type !== 'ordered-save') return reduceAlbumPages(state, action);
  const next = reduceAlbumPages(state, { type: 'saved', item: action.item, kind: action.change.kind });
  if (action.change.kind !== 'insert' || !next.pages.length) return next;
  const first = next.pages[0];
  const others = first.items.filter((item) => item.id !== action.item.id);
  const after = action.change.afterId ? others.findIndex((item) => item.id === action.change.afterId) : -1;
  const before = action.change.beforeId ? others.findIndex((item) => item.id === action.change.beforeId) : -1;
  const position = after >= 0 ? after + 1 : before >= 0 ? before : 0;
  const items = [...others.slice(0, position), action.item, ...others.slice(position)];
  return { ...next, pages: [{ ...first, items }, ...next.pages.slice(1)] };
}
const SHARE_READY_MS = 2 * 60 * 1000;
const THUMBNAIL_RENEW_MS = 55 * 60 * 1000;

export function Tile({ item, url, disabled, onView, onOpen, onExport, onDelete, onImageError, onImageLoad }: {
  item: AlbumItem; url?: string; disabled: boolean; onView: () => void; onOpen: () => void; onExport: () => void; onDelete: () => void; onImageError: () => void; onImageLoad: (image: HTMLImageElement) => void;
}) {
  const [visibleImage, setVisibleImage] = useState<{ url: string; renewed: boolean } | null>(null);
  const [nonCorsUrls, setNonCorsUrls] = useState<Set<string>>(() => new Set());
  const visibleUrl = visibleImage?.url ?? '';
  const label = albumPhotoLabel(item);
  const sources = [visibleUrl, url && url !== visibleUrl ? url : ''].filter(Boolean) as string[];
  return <>
    {item.placeholder && <img className="album-placeholder" src={item.placeholder} alt="" aria-hidden="true" />}
    {/* 서명된 비공개 R2 주소는 이미지 최적화 서버를 통과하지 않는다. */}
    {sources.map((source) => {
      const visible = source === visibleUrl;
      const noTransition = visible ? visibleImage?.renewed : Boolean(visibleImage);
      const nonCors = nonCorsUrls.has(source);
      return <img key={`${source}:${nonCors ? 'display' : 'cors'}`} className={`album-image${visible ? '' : ' album-image-pending'}${noTransition ? ' album-image-no-transition' : ''}`} crossOrigin={nonCors ? undefined : 'anonymous'} src={source} alt="" width={item.thumbnail_width} height={item.thumbnail_height} onLoad={visible ? undefined : (event) => { setVisibleImage({ url: source, renewed: Boolean(visibleImage) }); onImageLoad(event.currentTarget); }} onError={() => {
        // A cached non-CORS response or a CORS configuration error must not hide the photo.
        if (!nonCors) setNonCorsUrls((current) => new Set(current).add(source));
        else onImageError();
      }} />;
    })}
    {!item.is_public && <span className="album-private-badge" aria-hidden="true"><Icon icon={LockClosedIcon} /></span>}
    <button type="button" className="album-view" data-album-photo-id={item.id} aria-label={`앨범 사진 보기: ${label}${item.is_public ? '' : ' (비공개)'}`} disabled={disabled} onClick={onView} />
    <div className="album-actions">
      <IconButton label={`열기: ${label}`} tooltip="열기" size="sm" variant="ghost" isDisabled={disabled} icon={<Icon icon={ArrowUpRightIcon} />} onClick={(event) => { event.stopPropagation(); onOpen(); }} />
      <IconButton label={`내보내기: ${label}`} tooltip="내보내기" size="sm" variant="ghost" isDisabled={disabled} icon={<Icon icon={ArrowDownTrayIcon} />} onClick={(event) => { event.stopPropagation(); onExport(); }} />
      <IconButton label={`삭제: ${label}`} tooltip="삭제" size="sm" variant="ghost" isDisabled={disabled} icon={<Icon icon={TrashIcon} />} onClick={(event) => { event.stopPropagation(); onDelete(); }} />
    </div>
  </>;
}

const morePlaceholders: LayoutPhoto[][] = [Array.from({ length: 4 }, (_, index) => {
  const [width, height] = [[3, 4], [1, 1], [3, 2], [21, 9]][index];
  return { id: `loading-${index}`, width, height };
})];
function renderPlaceholder(id: string) { return <div className="album-skeleton"><Skeleton width="100%" height="100%" index={Number(id.split('-')[1])} /></div>; }

function AlbumPageGrid({ page, first, renderPhoto }: { page: AlbumPage; first: boolean; renderPhoto: (id: string) => ReactNode }) {
  const photos = useMemo(() => [albumPageLayoutPhotos(page.items.map((item) => ({ id: item.id, width: item.thumbnail_width, height: item.thumbnail_height })), first)], [first, page.items]);
  return <CollageGrid pages={photos} renderPhoto={renderPhoto} />;
}

export function AlbumGrid({ disabled, createDisabled, changes, onChangeHandled, onCreate, onOpen, onDeleted, cameras, films }: Props) {
  const [album, dispatch] = useReducer(reduceOrderedAlbumPages, initialAlbumPages);
  const [moreLoading, setMoreLoading] = useState(false);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [actionLabel, setActionLabel] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<AlbumItem | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<PreparedShare | null>(null);
  const [sharing, setSharing] = useState(false);
  // 목록보기 — 소유자 화면에서만, 마지막 선택을 기억한다(이 컴포넌트는 로그인 확인 뒤 브라우저에서만 그려진다)
  const [view, setView] = useState<AlbumViewMode>(readAlbumViewMode);
  const [rawSelected, setSelected] = useState<Set<string>>(() => new Set());
  const [bulkDeleteIds, setBulkDeleteIds] = useState<string[] | null>(null);
  const [bulkDeleteDone, setBulkDeleteDone] = useState(0);
  const retries = useRef(new Map<string, number>());
  const activeKeys = useRef(new Set<string>());
  const signedUrls = useRef<Record<string, string>>({});
  const pendingKeys = useRef(new Set<string>());
  const deletedIds = useRef(new Set<string>());
  const mounted = useRef(true);
  const shareTimer = useRef<number | undefined>(undefined);
  const exportController = useRef<AbortController | null>(null);
  const moreGeneration = useRef(0);
  const section = useRef<HTMLElement>(null);
  const scrollAnchor = useRef<{ id: string; top: number } | null>(null);
  const items = useMemo(() => album.pages.flatMap((page) => page.items), [album.pages]);
  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  // 앨범에서 사라진 사진(삭제·다른 변경)은 선택에서 뺀 값으로 쓴다
  const selected = useMemo(() => pruneSelection(rawSelected, items.map((item) => item.id)), [items, rawSelected]);
  const selectedItems = useMemo(() => items.filter((item) => selected.has(item.id)), [items, selected]);
  const nextChange = changes[0];

  useLayoutEffect(() => {
    // 추가 조회 중 앨범이 바뀌면 이전 오프셋의 결과를 버린다.
    if (disabled || changes.length) moreGeneration.current += 1;
  }, [disabled, changes]);

  const rememberScroll = useCallback((excludedId?: string) => {
    const elements = section.current?.querySelectorAll<HTMLElement>('[data-album-photo-id]') ?? [];
    for (const element of elements) {
      const id = element.dataset.albumPhotoId;
      const tile = element.closest<HTMLElement>('.collage-photo');
      if (!id || id === excludedId || !tile) continue;
      const rect = tile.getBoundingClientRect();
      if (rect.bottom > 0 && rect.top < window.innerHeight) { scrollAnchor.current = { id, top: rect.top }; return; }
    }
    scrollAnchor.current = null;
  }, []);
  useLayoutEffect(() => {
    const anchor = scrollAnchor.current;
    if (!anchor) return;
    scrollAnchor.current = null;
    const elements = section.current?.querySelectorAll<HTMLElement>('[data-album-photo-id]') ?? [];
    for (const element of elements) {
      if (element.dataset.albumPhotoId !== anchor.id) continue;
      const tile = element.closest<HTMLElement>('.collage-photo');
      if (tile) window.scrollBy(0, tile.getBoundingClientRect().top - anchor.top);
      break;
    }
  }, [album.pages]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; window.clearTimeout(shareTimer.current); exportController.current?.abort(); };
  }, []);
  useEffect(() => {
    let cancelled = false;
    readAlbumPage(0).then((page) => { if (!cancelled) dispatch({ type: 'loaded', items: page }); })
      .catch((failure) => { if (!cancelled) { setError(describeError(failure, '앨범을 불러오지 못했습니다.')); dispatch({ type: 'load-failed' }); } });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (album.loading || !nextChange) return;
    let cancelled = false;
    readAlbumItem(nextChange.id).then((item) => {
      if (!cancelled && !deletedIds.current.has(item.id)) { rememberScroll(); dispatch({ type: 'ordered-save', item, change: nextChange }); }
    }).catch((failure) => { if (!cancelled && !deletedIds.current.has(nextChange.id)) setError(describeError(failure, '저장한 사진을 앨범에서 불러오지 못했습니다.')); })
      .finally(() => { if (!cancelled) onChangeHandled(nextChange.sequence); });
    return () => { cancelled = true; };
  }, [album.loading, nextChange, onChangeHandled, rememberScroll]);

  const requestThumbnails = useCallback(async (keys: string[], renew = false, retry = 0) => {
    const needed = thumbnailKeysToRequest(keys.filter((key) => activeKeys.current.has(key)), signedUrls.current, pendingKeys.current, renew);
    for (const key of needed) pendingKeys.current.add(key);
    try {
        for (let i = 0; i < needed.length; i += 100) {
          const batch = needed.slice(i, i + 100);
          const response = await requestDownloadUrls(batch);
          if (response.urls.length !== batch.length || new Set(response.urls.map((entry) => entry.key)).size !== batch.length || response.urls.some((entry) => !batch.includes(entry.key))) throw new Error('앨범 이미지 주소를 확인할 수 없습니다.');
          for (const entry of response.urls) {
            if (!activeKeys.current.has(entry.key)) continue;
            signedUrls.current[entry.key] = retry ? `${entry.url}${entry.url.includes('#') ? '&' : '#'}retry=${retry}` : entry.url;
          }
          if (mounted.current) setUrls({ ...signedUrls.current });
        }
      } catch (failure) { if (mounted.current) setError(describeError(failure, '앨범 이미지를 불러오지 못했습니다.')); }
      finally { for (const key of needed) pendingKeys.current.delete(key); }
    }, []);
    useEffect(() => {
      activeKeys.current = new Set(items.map((item) => item.thumbnail_key));
      for (const key of Object.keys(signedUrls.current)) if (!activeKeys.current.has(key)) delete signedUrls.current[key];
      void requestThumbnails([...activeKeys.current]);
    }, [items, requestThumbnails]);
    useEffect(() => {
      const timer = window.setInterval(() => { void requestThumbnails([...activeKeys.current], true); }, THUMBNAIL_RENEW_MS);
      return () => window.clearInterval(timer);
    }, [requestThumbnails]);
  
    function retryImage(key: string) {
      const count = retries.current.get(key) ?? 0;
      if (count >= 2) { setError('앨범 이미지를 불러오지 못했습니다.'); return; }
      retries.current.set(key, count + 1);
      // 같은 초에 발급된 주소가 같아도 이미지가 다시 로드되도록 한다.
      void requestThumbnails([key], true, count + 1);
    }
    function clearPrepared() { window.clearTimeout(shareTimer.current); setPrepared(null); }
    async function more() {
      if (moreLoading || disabled || changes.length || actionBusy || sharing) return;
      const generation = moreGeneration.current;
      setMoreLoading(true); setError('');
      try {
        const page = await readAlbumPage(album.offset);
        if (mounted.current && generation === moreGeneration.current) dispatch({ type: 'more', items: page });
      } catch (failure) { if (mounted.current && generation === moreGeneration.current) setError(describeError(failure, '앨범을 더 불러오지 못했습니다.')); }
      finally { if (mounted.current) setMoreLoading(false); }
    }
    async function runAction(label: string, action: () => Promise<unknown>) {
      setActionBusy(true); setActionLabel(label); setError('');
      try { await action(); } catch (failure) { if (mounted.current) setError(describeError(failure, '앨범 작업을 완료하지 못했습니다.')); }
      finally { if (mounted.current) setActionBusy(false); }
    }
    async function prepareExport(item: AlbumItem) {
      clearPrepared();
      const controller = new AbortController();
      exportController.current = controller;
      await runAction('이미지 불러오는 중...', async () => {
        const result = await prepareAlbumExport(item, controller.signal);
        if (!mounted.current || controller.signal.aborted || result.kind !== 'share') return;
        setPrepared(result);
        shareTimer.current = window.setTimeout(() => setPrepared(null), SHARE_READY_MS);
      });
      if (exportController.current === controller) exportController.current = null;
    }
    function shareNow() {
      if (!prepared || sharing) return;
      let result: Promise<'shared' | 'downloaded' | 'cancelled'>;
      try { result = sharePreparedPhoto(prepared); }
      catch (failure) { setError(describeError(failure, '이미지를 내보내지 못했습니다.')); clearPrepared(); return; }
      setSharing(true);
      void result.catch((failure) => { if (mounted.current) setError(describeError(failure, '이미지를 내보내지 못했습니다.')); })
        .finally(() => { if (mounted.current) { clearPrepared(); setSharing(false); } });
    }
    async function remove() {
      if (!deleteTarget || actionBusy) return;
      const id = deleteTarget.id;
      setActionBusy(true); setError('');
      try {
        await deleteAlbumPhoto(id);
        deletedIds.current.add(id); rememberScroll(id); dispatch({ type: 'deleted', id });
        if (prepared?.photoId === id) clearPrepared();
        setDetailId((current) => current === id ? null : current);
        setDeleteTarget(null); onDeleted(id);
      } catch (failure) { setDeleteTarget(null); setError(describeError(failure, '앨범 사진을 삭제하지 못했습니다.')); }
      finally { setActionBusy(false); }
    }
  
    function changeView(value: string) {
      const mode: AlbumViewMode = value === 'list' ? 'list' : 'grid';
      setView(mode); writeAlbumViewMode(mode); setSelected(new Set());
    }
    async function downloadSelected() {
      const targets = selectedItems;
      if (!targets.length || actionBusy || sharing) return;
      // 1장은 단건 내보내기와 같은 경로(폰이면 공유)
      if (targets.length === 1) { await prepareExport(targets[0]); return; }
      clearPrepared();
      const controller = new AbortController();
      exportController.current = controller;
      const total = targets.length;
      await runAction(`다운로드 중 (0/${total})`, async () => {
        const names = bulkDownloadNames(targets);
        const output = await createFileOutput(total, () => mounted.current && !controller.signal.aborted);
        try {
          const urlByKey = new Map<string, string>();
          for (let i = 0; i < total; i += 100) {
            const { urls: entries } = await requestDownloadUrls(targets.slice(i, i + 100).map((item) => item.rendered_key));
            for (const entry of entries) urlByKey.set(entry.key, entry.url);
          }
          for (const [index, item] of targets.entries()) {
            try {
              const url = urlByKey.get(item.rendered_key);
              if (!url) throw new Error('이미지 주소를 불러오지 못했습니다.');
              const response = await fetch(url, { cache: 'no-store', signal: controller.signal });
              if (!response.ok) throw new Error('이미지를 불러오지 못했습니다.');
              await output.add(names[index], await response.blob());
            } catch (failure) {
              if (controller.signal.aborted) throw failure;
              throw new Error(`${total}장 중 ${index + 1}번째 사진을 받지 못해 다운로드를 멈췄습니다.`);
            }
            if (mounted.current) setActionLabel(`다운로드 중 (${index + 1}/${total})`);
          }
          await output.finish(() => { if (mounted.current) setActionLabel('압축 중...'); });
        } finally { output.dispose(); }
      });
      if (exportController.current === controller) exportController.current = null;
    }
    async function removeSelected() {
      if (!bulkDeleteIds || actionBusy) return;
      const ids = bulkDeleteIds;
      setActionBusy(true); setError(''); setBulkDeleteDone(0);
      // 콜백이 예외를 던져도 확인창이 잠기지 않게 finally로 busy를 푼다
      let result: Awaited<ReturnType<typeof deleteSequentially>> | null = null;
      try {
      result = await deleteSequentially(ids, deleteAlbumPhoto, {
        isActive: () => mounted.current,
        onProgress: (done) => { if (mounted.current) setBulkDeleteDone(done); },
        onDeleted: (id) => {
          if (!mounted.current) return;
          deletedIds.current.add(id); rememberScroll(id); dispatch({ type: 'deleted', id });
          setPrepared((current) => current?.photoId === id ? null : current);
          setDetailId((current) => current === id ? null : current);
          setSelected((current) => { const next = new Set(current); next.delete(id); return next; });
          onDeleted(id);
        },
      });
    } finally {
      if (mounted.current) { setActionBusy(false); setBulkDeleteIds(null); }
    }
    if (!mounted.current || !result) return;
    // 실패한 장은 선택에 남는다
    const message = bulkDeleteFailureMessage(ids.length, result.failed.length);
    if (message) setError(message);
  }

  const detail = detailId ? byId.get(detailId) : undefined;
  const transfer = (actionBusy && !deleteTarget && !bulkDeleteIds || prepared) && <div role="status" aria-live="polite">
    {actionBusy && !deleteTarget && !bulkDeleteIds ? <Spinner label={actionLabel} /> : prepared && <div className="album-share-ready"><span>{sharing ? '공유 중...' : '사진을 공유할 준비가 됐습니다.'}</span><ActionButton label="공유" variant="primary" isDisabled={sharing} onClick={shareNow} /><ActionButton label="취소" isDisabled={sharing} onClick={clearPrepared} /></div>}
  </div>;
  const actionsDisabled = disabled || moreLoading || actionBusy || sharing;
  async function changePublic(id: string, isPublic: boolean) {
    await updateAlbumPhotoPublic(id, isPublic);
    if (mounted.current && !deletedIds.current.has(id)) dispatch({ type: 'public', id, isPublic });
  }
  function editItem(item: AlbumItem) {
    setDetailId(null);
    void runAction('앨범 사진 불러오는 중...', () => onOpen(item, urls[item.thumbnail_key]));
  }
  function renderPhoto(id: string) {
    if (id === CREATE_TILE_ID) return <button type="button" className="album-create" aria-label="새로 만들기" disabled={createDisabled || moreLoading || actionBusy || sharing} onClick={onCreate}><Icon icon={PlusIcon} /><span>새로 만들기</span></button>;
    const item = byId.get(id);
    if (!item) return null;
    return <Tile item={item} url={urls[item.thumbnail_key]} disabled={actionsDisabled} onView={() => { if (prepared && prepared.photoId !== item.id) clearPrepared(); setError(''); setDetailId(item.id); }} onOpen={() => editItem(item)} onExport={() => { void prepareExport(item); }} onDelete={() => setDeleteTarget(item)} onImageError={() => retryImage(item.thumbnail_key)} onImageLoad={(image) => { retries.current.delete(item.thumbnail_key); backfillAlbumPlaceholder(item, image); }} />;
  }
  const listDisabled = actionsDisabled || Boolean(bulkDeleteIds);
  const selectedCount = selectedItems.length;
  return <section ref={section} className="album-section" aria-label="앨범">
    <div className="album-toolbar">
      {view === 'list' && <ActionButton label="새로 만들기" icon={<Icon icon={PlusIcon} />} isDisabled={createDisabled || moreLoading || actionBusy || sharing} onClick={onCreate} />}
      <span className="album-view-toggle"><SegmentedControl label="보기 방식" size="sm" value={view} isDisabled={actionBusy || sharing} onChange={changeView}>
        <SegmentedControlItem value="grid" label="격자 보기" isLabelHidden icon={<Icon icon={Squares2X2Icon} />} />
        <SegmentedControlItem value="list" label="목록 보기" isLabelHidden icon={<Icon icon={ListBulletIcon} />} />
      </SegmentedControl></span>
    </div>
    {error && <Banner status="error" title={error} container="section" />}
    {view === 'list' && <div className="album-selection"><TableSelectionToolbar label="선택한 사진" clearLabel="선택 해제" renderSelectionLabel={(count) => `${count}장 선택`}
      selection={{ selectedKeys: selected, selectedCount, hasSelection: selectedCount > 0, clearSelection: () => setSelected(new Set()) }}
      startContent={<>
        <ActionButton label={`다운로드 ${selectedCount}장`} variant="ghost" isDisabled={listDisabled} onClick={() => { void downloadSelected(); }} />
        <ActionButton label={`삭제 ${selectedCount}장`} variant="ghost" isDisabled={listDisabled} onClick={() => { setBulkDeleteDone(0); setBulkDeleteIds(selectedItems.map((item) => item.id)); }} />
      </>} /></div>}
    {view === 'grid'
      ? <div className="album-pages">{(album.pages.length ? album.pages : [{ id: -1, items: [] }]).map((page, index) => <AlbumPageGrid key={index === 0 ? 'first' : page.id} page={page} first={index === 0} renderPhoto={renderPhoto} />)}</div>
      : <AlbumList items={items} urls={urls} cameras={cameras} films={films} selected={selected} onSelectedChange={setSelected} disabled={listDisabled} loading={album.loading}
        onView={(item) => { if (prepared && prepared.photoId !== item.id) clearPrepared(); setError(''); setDetailId(item.id); }}
        onImageError={(item) => retryImage(item.thumbnail_key)}
        onImageLoad={(item, image) => { retries.current.delete(item.thumbnail_key); backfillAlbumPlaceholder(item, image); }} />}
    {view === 'grid' && moreLoading && <div className="album-more-skeleton"><CollageGrid pages={morePlaceholders} renderPhoto={renderPlaceholder} /></div>}
    {album.hasMore && <div className="album-more"><ActionButton label={moreLoading ? '불러오는 중...' : '더 보기'} isDisabled={moreLoading || disabled || Boolean(changes.length) || actionBusy || sharing} onClick={() => { void more(); }} /></div>}
    {!detail && transfer && <div className="album-transfer-progress">{transfer}</div>}
    {detail && <AlbumDetail key={`${detail.id}:${detail.rendered_key}`} item={detail} thumbnailUrl={urls[detail.thumbnail_key]} disabled={actionsDisabled} error={error} transfer={transfer} onClose={() => setDetailId(null)} onEdit={() => editItem(detail)} onExport={() => { void prepareExport(detail); }} onDelete={() => setDeleteTarget(detail)} onPublicChange={(value) => changePublic(detail.id, value)} />}
    <AlertDialog isOpen={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open && !actionBusy) setDeleteTarget(null); }} title="사진 삭제" description="앨범 사진과 원본, 완성본을 삭제할까요?" actionLabel="삭제" cancelLabel="취소" isActionLoading={actionBusy} onAction={() => { void remove(); }} />
    <AlertDialog isOpen={Boolean(bulkDeleteIds)} onOpenChange={(open) => { if (!open && !actionBusy) setBulkDeleteIds(null); }} title="사진 삭제"
      description={actionBusy ? `삭제 중 (${bulkDeleteDone}/${bulkDeleteIds?.length ?? 0})` : `${bulkDeleteIds?.length ?? 0}장을 삭제할까요? 되돌릴 수 없습니다.`}
      actionLabel="삭제" cancelLabel="취소" isActionLoading={actionBusy} onAction={() => { void removeSelected(); }} />
  </section>;
}
