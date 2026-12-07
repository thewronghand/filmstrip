'use client';

import { ArrowDownTrayIcon, ArrowUpOnSquareIcon, ArrowUpRightIcon, ListBulletIcon, LockClosedIcon, PlusIcon, Squares2X2Icon, TrashIcon } from '@heroicons/react/24/outline';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Spinner } from '@astryxdesign/core/Spinner';
import { TableSelectionToolbar } from '@astryxdesign/core/Table';
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ActionButton } from '@/components/ActionButton';
import { AlbumDetail } from '@/components/AlbumDetail';
import { AlbumList } from '@/components/AlbumList';
import { CollageGrid } from '@/components/CollageGrid';
import { InstaExportDialog } from '@/components/InstaExportDialog';
import { PhotoGlow } from '@/components/PhotoGlow';
import { albumPhotoLabel, deleteAlbumPhoto, initialAlbumPages, prepareAlbumExport, prepareAlbumShareBatch, readAlbumItem, readAlbumPage, reduceAlbumPages, sharePreparedPhoto, thumbnailKeysToRequest, type AlbumChange, type AlbumItem, type AlbumPage, type AlbumPages, type AlbumPagesAction, type PreparedShare, updateAlbumPhotoPublic } from '@/lib/album-gallery';
import { bulkDeleteFailureMessage, bulkDownloadNames, deleteSequentially, pruneSelection } from '@/lib/album-list';
import { migrateLegacyAlbumViewMode, writeAlbumViewMode, type AlbumViewMode } from '@/lib/album-view';
import { backfillAlbumGlow } from '@/lib/album-glow';
import { backfillAlbumPlaceholder } from '@/lib/album-placeholder';
import { createFileOutput } from '@/lib/batch-export';
import { describeError } from '@/lib/errors';
import type { OwnerInitialAlbum } from '@/lib/home-initial';
import { afterDecode, imageLoadHandlers } from '@/lib/image-settle';
import { afterShareOutcome, bulkExportActions, currentExportPlatform, hasFileShare, SHARE_CHUNK_SIZE, singleExportButtons, type AlbumExportIntent, type ExportPlatform } from '@/lib/export-platform';
import { albumPageLayoutPhotos, CREATE_TILE_ID } from '@/lib/layouts/collage';
import type { Glow } from '@/lib/glow';
import type { LayoutPhoto } from '@/lib/layouts/types';
import type { Camera, Film } from '@/lib/models';
import { requestDownloadUrls } from '@/lib/storage';

export interface AlbumGridChange extends AlbumChange { afterId?: string; beforeId?: string }
// initialPage: 서버가 렌더한 첫 페이지와 썸네일 서명 URL(없으면 지금처럼 브라우저가 받는다). initialView: 쿠키의 보기 선택
interface Props { initialPage?: OwnerInitialAlbum | null; initialView?: AlbumViewMode; disabled: boolean; createDisabled: boolean; changes: AlbumGridChange[]; onChangeHandled: (sequence: number) => void; onCreate: () => void; onOpen: (item: AlbumItem) => Promise<void>; onDeleted: (id: string) => void; cameras: readonly Camera[]; films: readonly Film[] }

// 저장 알림은 한 장당 한 건만 보내고, 이미 저장된 같은 묶음의 이웃으로 자리를 정한다.
export function albumSaveChange(photos: readonly { id: string }[], saved: ReadonlyMap<string, { id: string }>, photoId: string, id: string, kind: 'insert' | 'update', sequence: number): AlbumGridChange {
  const index = photos.findIndex((photo) => photo.id === photoId);
  let afterId: string | undefined;
  let beforeId: string | undefined;
  for (let i = index - 1; i >= 0 && !afterId; i--) afterId = saved.get(photos[i].id)?.id;
  for (let i = index + 1; i < photos.length && !beforeId; i++) beforeId = saved.get(photos[i].id)?.id;
  return { id, kind, sequence, afterId, beforeId };
}

type OrderedAlbumAction = AlbumPagesAction | { type: 'ordered-save'; item: AlbumItem; change: AlbumGridChange } | { type: 'public'; id: string; isPublic: boolean } | { type: 'glow'; id: string; glow: Glow };
export function reduceOrderedAlbumPages(state: AlbumPages, action: OrderedAlbumAction): AlbumPages {
  // 공개 여부만 바꾸면 자리(updated_at 순서)는 그대로 둔다
  if (action.type === 'public') return { ...state, pages: state.pages.map((page) => page.items.some((item) => item.id === action.id) ? { ...page, items: page.items.map((item) => item.id === action.id ? { ...item, is_public: action.isPublic } : item) } : page) };
  // 백필한 색 번짐도 자리는 그대로 두고 그 사진만 바꾼다(다음 로딩부터 쓰인다)
  if (action.type === 'glow') return { ...state, pages: state.pages.map((page) => page.items.some((item) => item.id === action.id) ? { ...page, items: page.items.map((item) => item.id === action.id ? { ...item, glow: action.glow } : item) } : page) };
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
export function shareReadyText(count: number, chunkIndex: number): string {
  if (chunkIndex > 0) return `다음 ${count}장을 공유할 준비가 됐습니다.`;
  return count > 1 ? `${count}장을 공유할 준비가 됐습니다.` : '사진을 공유할 준비가 됐습니다.';
}
/** 공유 준비가 만료돼 비울 때, 남은 묶음이 있었으면 안내한다(지금 묶음 + 남은 묶음 장수). */
export function expiredShareNotice(preparedCount: number, queuedCount: number): string | null {
  return queuedCount > 0 ? `남은 ${preparedCount + queuedCount}장 공유가 취소됐습니다.` : null;
}
const SHARE_READY_MS = 2 * 60 * 1000;
function subscribeNothing() { return () => {}; }
const serverPlatform = (): ExportPlatform => 'desktop';
const serverFileShare = () => false;
const THUMBNAIL_RENEW_MS = 55 * 60 * 1000;

export function Tile({ item, url, disabled, failed = false, platform = 'desktop', fileShare = false, onView, onOpen, onExport, onDelete, onImageError, onImageLoad }: {
  item: AlbumItem; url?: string; disabled: boolean; failed?: boolean; platform?: ExportPlatform; fileShare?: boolean; onView: () => void; onOpen: () => void; onExport: (intent: AlbumExportIntent) => void; onDelete: () => void; onImageError: () => void; onImageLoad: (image: HTMLImageElement) => void;
}) {
  // renewed: 서명 URL 갱신으로 바뀐 이미지, cached: 처음부터 이미 받아져 있던 이미지 — 둘 다 걷힘 없이 바로
  const [visibleImage, setVisibleImage] = useState<{ url: string; renewed: boolean; cached?: boolean } | null>(null);
  const [nonCorsUrls, setNonCorsUrls] = useState<Set<string>>(() => new Set());
  // 로딩 효과: 보이는 중 → 걷히는 중 → 제거
  const [glowPhase, setGlowPhase] = useState<'on' | 'fading' | 'off'>('on');
  const glowFaded = useCallback(() => setGlowPhase('off'), []);
  const visibleUrl = visibleImage?.url ?? '';
  const label = albumPhotoLabel(item);
  const sources = [visibleUrl, url && url !== visibleUrl ? url : ''].filter(Boolean) as string[];
  const exportButtons = singleExportButtons(platform, fileShare);
  function reveal(source: string, image: HTMLImageElement, cached: boolean) {
    const renewed = Boolean(visibleImage);
    onImageLoad(image);
    if (renewed || cached) { setVisibleImage({ url: source, renewed, cached }); if (!renewed) setGlowPhase('off'); return; }
    // 디코드가 끝난 뒤 사진과 효과 층을 함께 바꾼다
    afterDecode(image, () => { setVisibleImage((current) => current ?? { url: source, renewed: false }); setGlowPhase((phase) => phase === 'on' ? 'fading' : phase); });
  }
  return <>
    {glowPhase !== 'off' && <PhotoGlow id={item.id} glow={item.glow} placeholder={item.placeholder} width={item.thumbnail_width} height={item.thumbnail_height} fading={glowPhase === 'fading'} onFaded={glowFaded} failed={failed} />}
    {/* 서명된 비공개 R2 주소는 이미지 최적화 서버를 통과하지 않는다. 격자는 커버 아래라 지연 로딩. */}
    {sources.map((source) => {
      const visible = source === visibleUrl;
      const noTransition = visible ? visibleImage?.renewed || visibleImage?.cached : Boolean(visibleImage);
      const nonCors = nonCorsUrls.has(source);
      return <img key={`${source}:${nonCors ? 'display' : 'cors'}`} loading="lazy" className={`album-image${visible ? '' : ' album-image-pending'}${noTransition ? ' album-image-no-transition' : ''}`} crossOrigin={nonCors ? undefined : 'anonymous'} src={source} alt="" width={item.thumbnail_width} height={item.thumbnail_height} {...imageLoadHandlers((image, cached) => { if (!visible) reveal(source, image, cached); }, () => {
        // A cached non-CORS response or a CORS configuration error must not hide the photo.
        if (!nonCors) setNonCorsUrls((current) => new Set(current).add(source));
        else onImageError();
      })} />;
    })}
    {!item.is_public && <span className="album-private-badge" aria-hidden="true"><Icon icon={LockClosedIcon} /></span>}
    <button type="button" className="album-view" data-album-photo-id={item.id} aria-label={`앨범 사진 보기: ${label}${item.is_public ? '' : ' (비공개)'}`} disabled={disabled} onClick={onView} />
    <div className="album-actions">
      <IconButton label={`열기: ${label}`} tooltip="열기" size="sm" variant="ghost" isDisabled={disabled} icon={<Icon icon={ArrowUpRightIcon} />} onClick={(event) => { event.stopPropagation(); onOpen(); }} />
      {/* Android는 저장(바로 다운로드)과 공유(파일 공유를 지원할 때만)를 나눈다 */}
      {exportButtons ? exportButtons.map((intent) => intent === 'save'
        ? <IconButton key={intent} label={`저장: ${label}`} tooltip="저장" size="sm" variant="ghost" isDisabled={disabled} icon={<Icon icon={ArrowDownTrayIcon} />} onClick={(event) => { event.stopPropagation(); onExport('save'); }} />
        : <IconButton key={intent} label={`공유: ${label}`} tooltip="공유" size="sm" variant="ghost" isDisabled={disabled} icon={<Icon icon={ArrowUpOnSquareIcon} />} onClick={(event) => { event.stopPropagation(); onExport('share'); }} />)
        : <IconButton label={`내보내기: ${label}`} tooltip="내보내기" size="sm" variant="ghost" isDisabled={disabled} icon={<Icon icon={ArrowDownTrayIcon} />} onClick={(event) => { event.stopPropagation(); onExport('share'); }} />}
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

export function AlbumGrid({ initialPage = null, initialView = 'grid', disabled, createDisabled, changes, onChangeHandled, onCreate, onOpen, onDeleted, cameras, films }: Props) {
  const [album, dispatch] = useReducer(reduceOrderedAlbumPages, initialPage, (page) => page ? reduceAlbumPages(initialAlbumPages, { type: 'loaded', items: page.items }) : initialAlbumPages);
  const [moreLoading, setMoreLoading] = useState(false);
  const [urls, setUrls] = useState<Record<string, string>>(() => ({ ...initialPage?.urls }));
  const [error, setError] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [actionLabel, setActionLabel] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<AlbumItem | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<PreparedShare | null>(null);
  const [sharing, setSharing] = useState(false);
  // 일괄 공유: 지금 준비된 묶음 뒤에 남은 사진(10장 단위로 하나씩 준비·공유)
  const shareQueue = useRef<{ items: AlbumItem[]; names: string[] } | null>(null);
  const [shareChunkIndex, setShareChunkIndex] = useState(0);
  // 서버 렌더·하이드레이션은 데스크톱 기준으로 그리고, 브라우저에서 실제 기기 값으로 바꾼다(첫 렌더 불일치 방지)
  const platform = useSyncExternalStore<ExportPlatform>(subscribeNothing, currentExportPlatform, serverPlatform);
  const fileShare = useSyncExternalStore(subscribeNothing, hasFileShare, serverFileShare);
  // 공유 시트를 취소하면 같은 묶음을 다시 공유할 수 있게 두고 안내한다
  const [shareCancelled, setShareCancelled] = useState(false);
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  // 목록보기 — 소유자 화면에서만, 마지막 선택을 쿠키로 기억한다(서버가 첫 화면을 같은 보기로 그린다)
  const [view, setView] = useState<AlbumViewMode>(initialView);
  const [rawSelected, setSelected] = useState<Set<string>>(() => new Set());
  const [bulkDeleteIds, setBulkDeleteIds] = useState<string[] | null>(null);
  const [bulkDeleteDone, setBulkDeleteDone] = useState(0);
  // 인스타용 여백 내보내기 대상(상세 1장 또는 목록 선택)
  const [instaItems, setInstaItems] = useState<AlbumItem[] | null>(null);
  const retries = useRef(new Map<string, number>());
  const activeKeys = useRef(new Set<string>());
  const signedUrls = useRef<Record<string, string>>({ ...initialPage?.urls });
  // 서버가 첫 페이지를 줬으면 다시 받지 않는다(처음 마운트 때 한 번만 본다)
  const hasInitialPage = useRef(Boolean(initialPage));
  const pendingKeys = useRef(new Set<string>());
  const deletedIds = useRef(new Set<string>());
  const mounted = useRef(true);
  // 재시도를 다 쓰고도 못 받은 썸네일 — 그 칸의 로딩 효과는 움직임을 멈춘다
  const [failedKeys, setFailedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const clearFailed = useCallback((key: string) => setFailedKeys((current) => current.has(key) ? new Set([...current].filter((value) => value !== key)) : current), []);
  const glowSaved = useCallback((id: string, glow: Glow) => { if (mounted.current && !deletedIds.current.has(id)) dispatch({ type: 'glow', id, glow }); }, []);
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
    // 예전 localStorage 보기 선택을 한 번 쿠키로 옮긴다(쿠키가 없던 첫 방문이라 서버는 격자로 그렸다)
    let legacy: AlbumViewMode | null = null;
    try { legacy = migrateLegacyAlbumViewMode(window.localStorage, document); } catch { legacy = null; }
    // localStorage는 하이드레이션 뒤에야 읽을 수 있어 effect에서 한 번 바꾼다(이주는 한 번뿐이라 연쇄 렌더 걱정 없음)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (legacy && legacy !== initialView) setView(legacy);
  }, [initialView]);
  useEffect(() => {
    if (hasInitialPage.current) return;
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
      if (count >= 2) { setError('앨범 이미지를 불러오지 못했습니다.'); setFailedKeys((current) => current.has(key) ? current : new Set(current).add(key)); return; }
      retries.current.set(key, count + 1);
      // 같은 초에 발급된 주소가 같아도 이미지가 다시 로드되도록 한다.
      void requestThumbnails([key], true, count + 1);
    }
    function clearPrepared() { window.clearTimeout(shareTimer.current); setPrepared(null); shareQueue.current = null; setShareCancelled(false); }
    function holdPrepared(result: PreparedShare) {
      setPrepared(result); setShareNotice(null);
      shareTimer.current = window.setTimeout(() => {
        // 만료: 남은 묶음이 말없이 사라지지 않게 알린다
        const notice = expiredShareNotice(result.files.length, shareQueue.current?.items.length ?? 0);
        clearPrepared();
        if (mounted.current) setShareNotice(notice);
      }, SHARE_READY_MS);
    }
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
      setActionBusy(true); setActionLabel(label); setError(''); setShareNotice(null);
      try { await action(); } catch (failure) { if (mounted.current) setError(describeError(failure, '앨범 작업을 완료하지 못했습니다.')); }
      finally { if (mounted.current) setActionBusy(false); }
    }
    async function prepareExport(item: AlbumItem, intent: AlbumExportIntent) {
      clearPrepared();
      const controller = new AbortController();
      exportController.current = controller;
      await runAction('이미지 불러오는 중...', async () => {
        const result = await prepareAlbumExport(item, controller.signal, intent, platform);
        if (!mounted.current || controller.signal.aborted || result.kind !== 'share') return;
        setShareChunkIndex(0); holdPrepared(result);
      });
      if (exportController.current === controller) exportController.current = null;
    }
    // 일괄 공유의 다음 묶음(10장)을 받아 둔다. 공유는 사용자가 '공유'를 누를 때 한다.
    async function prepareShareChunk(queue: { items: AlbumItem[]; names: string[] }, chunkIndex: number) {
      clearPrepared();
      const controller = new AbortController();
      exportController.current = controller;
      await runAction('불러오는 중...', async () => {
        let current = queue;
        for (let index = chunkIndex; current.items.length; index++) {
          const items = current.items.slice(0, SHARE_CHUNK_SIZE);
          const names = current.names.slice(0, SHARE_CHUNK_SIZE);
          const rest = { items: current.items.slice(SHARE_CHUNK_SIZE), names: current.names.slice(SHARE_CHUNK_SIZE) };
          setActionLabel(`불러오는 중 (0/${items.length})`);
          const result = await prepareAlbumShareBatch(items, names, controller.signal, (done) => { if (mounted.current) setActionLabel(`불러오는 중 (${done}/${items.length})`); });
          if (!mounted.current || controller.signal.aborted) return;
          if (result.kind === 'share') {
            setShareChunkIndex(index); holdPrepared(result);
            shareQueue.current = rest.items.length ? rest : null;
            return;
          }
          // 파일 공유를 못 하면 그 묶음은 JPEG로 받았으니 다음 묶음도 이어서 받는다
          current = rest;
        }
      });
      if (exportController.current === controller) exportController.current = null;
    }
    function shareNow() {
      if (!prepared || sharing) return;
      const queue = shareQueue.current;
      const nextIndex = shareChunkIndex + 1;
      let result: Promise<'shared' | 'downloaded' | 'cancelled'>;
      setShareCancelled(false);
      // 언마운트되면 폴백 다운로드의 남은 장을 멈춘다
      try { result = sharePreparedPhoto(prepared, () => mounted.current); }
      catch (failure) { setError(describeError(failure, '이미지를 내보내지 못했습니다.')); clearPrepared(); return; }
      setSharing(true);
      void result.then((outcome) => outcome, (failure) => { if (mounted.current) setError(describeError(failure, '이미지를 내보내지 못했습니다.')); return 'failed' as const; })
        .then((outcome) => {
          if (!mounted.current) return;
          setSharing(false);
          const next = afterShareOutcome(outcome, Boolean(queue));
          // 취소: 준비된 묶음과 남은 묶음을 그대로 둔다(편집기 팝오버와 같음)
          if (next === 'keep') { setShareCancelled(true); return; }
          clearPrepared();
          if (next === 'next' && queue) void prepareShareChunk(queue, nextIndex);
        });
    }
    async function remove() {
      if (!deleteTarget || actionBusy) return;
      const id = deleteTarget.id;
      setActionBusy(true); setError('');
      try {
        await deleteAlbumPhoto(id);
        deletedIds.current.add(id); rememberScroll(id); dispatch({ type: 'deleted', id });
        if (prepared?.photoIds.includes(id) || shareQueue.current?.items.some((item) => item.id === id)) clearPrepared();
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
      // 1장은 단건 '저장'과 같은 경로(데스크톱·Android 모두 JPEG 다운로드)
      if (targets.length === 1) { await prepareExport(targets[0], 'save'); return; }
      clearPrepared();
      const controller = new AbortController();
      exportController.current = controller;
      const total = targets.length;
      await runAction(`다운로드 중 (0/${total})`, async () => {
        const names = bulkDownloadNames(targets);
        // 데스크톱은 ZIP, 폰은 JPEG를 한 장씩
        const output = await createFileOutput(total, () => mounted.current && !controller.signal.aborted, platform);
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
    async function shareSelected() {
      const targets = selectedItems;
      if (!targets.length || actionBusy || sharing) return;
      if (targets.length === 1) { await prepareExport(targets[0], 'share'); return; }
      await prepareShareChunk({ items: [...targets], names: bulkDownloadNames(targets) }, 0);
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
          if (prepared?.photoIds.includes(id) || shareQueue.current?.items.some((item) => item.id === id)) clearPrepared();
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
  const transfer = (actionBusy && !deleteTarget && !bulkDeleteIds || prepared || shareNotice) && <div role="status" aria-live="polite">
    {actionBusy && !deleteTarget && !bulkDeleteIds ? <Spinner label={actionLabel} /> : !prepared ? <span>{shareNotice}</span> : <div className="album-share-ready"><span>{sharing ? '공유 중...' : shareCancelled ? '공유가 취소됐습니다.' : shareReadyText(prepared.files.length, shareChunkIndex)}</span><ActionButton label="공유" variant="primary" isDisabled={sharing} onClick={shareNow} /><ActionButton label="취소" isDisabled={sharing} onClick={clearPrepared} /></div>}
  </div>;
  const actionsDisabled = disabled || moreLoading || actionBusy || sharing;
  async function changePublic(id: string, isPublic: boolean) {
    await updateAlbumPhotoPublic(id, isPublic);
    if (mounted.current && !deletedIds.current.has(id)) dispatch({ type: 'public', id, isPublic });
  }
  function editItem(item: AlbumItem) {
    setDetailId(null);
    void runAction('앨범 사진 불러오는 중...', () => onOpen(item));
  }
  function renderPhoto(id: string) {
    if (id === CREATE_TILE_ID) return <button type="button" className="album-create" aria-label="새로 만들기" disabled={createDisabled || moreLoading || actionBusy || sharing} onClick={onCreate}><Icon icon={PlusIcon} /><span>새로 만들기</span></button>;
    const item = byId.get(id);
    if (!item) return null;
    return <Tile item={item} url={urls[item.thumbnail_key]} disabled={actionsDisabled} failed={failedKeys.has(item.thumbnail_key)} platform={platform} fileShare={fileShare} onView={() => { if (prepared && !prepared.photoIds.includes(item.id)) clearPrepared(); setError(''); setDetailId(item.id); }} onOpen={() => editItem(item)} onExport={(intent) => { void prepareExport(item, intent); }} onDelete={() => setDeleteTarget(item)} onImageError={() => retryImage(item.thumbnail_key)} onImageLoad={(image) => { retries.current.delete(item.thumbnail_key); clearFailed(item.thumbnail_key); backfillAlbumPlaceholder(item, image); backfillAlbumGlow(item, image, glowSaved); }} />;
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
        {bulkExportActions(platform, fileShare).map((action) => action === 'download'
          ? <ActionButton key={action} label={`다운로드 ${selectedCount}장`} variant="ghost" isDisabled={listDisabled} onClick={() => { void downloadSelected(); }} />
          : <ActionButton key={action} label={`공유 ${selectedCount}장`} variant="ghost" isDisabled={listDisabled} onClick={() => { void shareSelected(); }} />)}
        <ActionButton label={`인스타용 ${selectedCount}장`} variant="ghost" isDisabled={listDisabled} onClick={() => setInstaItems([...selectedItems])} />
        <ActionButton label={`삭제 ${selectedCount}장`} variant="ghost" isDisabled={listDisabled} onClick={() => { setBulkDeleteDone(0); setBulkDeleteIds(selectedItems.map((item) => item.id)); }} />
      </>} /></div>}
    {view === 'grid'
      ? <div className="album-pages">{(album.pages.length ? album.pages : [{ id: -1, items: [] }]).map((page, index) => <AlbumPageGrid key={index === 0 ? 'first' : page.id} page={page} first={index === 0} renderPhoto={renderPhoto} />)}</div>
      : <AlbumList items={items} urls={urls} cameras={cameras} films={films} selected={selected} onSelectedChange={setSelected} disabled={listDisabled} loading={album.loading}
        onView={(item) => { if (prepared && !prepared.photoIds.includes(item.id)) clearPrepared(); setError(''); setDetailId(item.id); }}
        onImageError={(item) => retryImage(item.thumbnail_key)}
        onImageLoad={(item, image) => { retries.current.delete(item.thumbnail_key); clearFailed(item.thumbnail_key); backfillAlbumPlaceholder(item, image); backfillAlbumGlow(item, image, glowSaved); }} />}
    {view === 'grid' && moreLoading && <div className="album-more-skeleton"><CollageGrid pages={morePlaceholders} renderPhoto={renderPlaceholder} /></div>}
    {album.hasMore && <div className="album-more"><ActionButton label={moreLoading ? '불러오는 중...' : '더 보기'} isDisabled={moreLoading || disabled || Boolean(changes.length) || actionBusy || sharing} onClick={() => { void more(); }} /></div>}
    {!detail && transfer && <div className="album-transfer-progress">{transfer}</div>}
    {detail && <AlbumDetail key={`${detail.id}:${detail.rendered_key}`} item={detail} disabled={actionsDisabled} error={error} transfer={transfer} onClose={() => setDetailId(null)} onEdit={() => editItem(detail)} platform={platform} fileShare={fileShare} onExport={(intent) => { void prepareExport(detail, intent); }} onDelete={() => setDeleteTarget(detail)} onInsta={() => setInstaItems([detail])} onPublicChange={(value) => changePublic(detail.id, value)} />}
    {instaItems && instaItems.length > 0 && <InstaExportDialog items={instaItems} names={bulkDownloadNames(instaItems)} platform={platform} fileShare={fileShare} onClose={() => setInstaItems(null)} />}
    <AlertDialog isOpen={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open && !actionBusy) setDeleteTarget(null); }} title="사진 삭제" description="앨범 사진과 원본, 완성본을 삭제할까요?" actionLabel="삭제" cancelLabel="취소" isActionLoading={actionBusy} onAction={() => { void remove(); }} />
    <AlertDialog isOpen={Boolean(bulkDeleteIds)} onOpenChange={(open) => { if (!open && !actionBusy) setBulkDeleteIds(null); }} title="사진 삭제"
      description={actionBusy ? `삭제 중 (${bulkDeleteDone}/${bulkDeleteIds?.length ?? 0})` : `${bulkDeleteIds?.length ?? 0}장을 삭제할까요? 되돌릴 수 없습니다.`}
      actionLabel="삭제" cancelLabel="취소" isActionLoading={actionBusy} onAction={() => { void removeSelected(); }} />
  </section>;
}
