'use client';

import { Banner } from '@astryxdesign/core/Banner';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActionButton } from '@/components/ActionButton';
import { CollageGrid } from '@/components/CollageGrid';
import { Header } from '@/components/Header';
import { FittedPhotoGlow, PhotoGlow } from '@/components/PhotoGlow';
import { describeError } from '@/lib/errors';
import type { AlbumViewer, GuestInitialAlbum } from '@/lib/home-initial';
import { afterDecode, imageLoadHandlers } from '@/lib/image-settle';
import { albumPageLayoutPhotos } from '@/lib/layouts/collage';
import { publicPhotoLabel, PUBLIC_ALBUM_PAGE_SIZE, type PublicAlbumItem } from '@/lib/public-album';
import { fetchPublicAlbumPage, requestPublicImageUrls } from '@/lib/public-album-client';

// 비로그인 게스트용 읽기 전용 앨범 — 공개 라우트(/api/public/*)만 쓰고, 편집·내보내기·삭제·백필은 없다.
const THUMBNAIL_RENEW_MS = 55 * 60 * 1000;

// slug: 이 앨범 주인의 링크 이름(null이면 받을 공개 사진이 없다 — 홈 프로필 미등록). homeHref: 로고 주소.
// viewer: 다른 사람 페이지를 보는 로그인한 허용 계정(로그아웃 버튼·'내 앨범'), 없으면 로그인 버튼.
// initial: 서버가 렌더한 첫 페이지와 썸네일 서명 URL(없으면 지금처럼 브라우저가 받는다)
interface Props { slug: string | null; homeHref?: string; onSignIn: () => void; viewer?: AlbumViewer | null; onSignOut?: () => void; authMessage: string; initial?: GuestInitialAlbum | null }

function GuestPage({ items, renderPhoto }: { items: PublicAlbumItem[]; renderPhoto: (id: string) => ReactNode }) {
  const pages = useMemo(() => [albumPageLayoutPhotos(items.map((item) => ({ id: item.id, width: item.thumbnail_width, height: item.thumbnail_height })), false)], [items]);
  return <CollageGrid pages={pages} renderPhoto={renderPhoto} />;
}

// 갱신된 서명 URL은 새 이미지가 로드될 때까지 기존 이미지를 유지한 채 뒤에서 받는다(img는 사진 id 기준으로 유지)
function GuestTile({ item, url, failed = false, onView, onImageError, onImageLoad }: { item: PublicAlbumItem; url?: string; failed?: boolean; onView: () => void; onImageError: () => void; onImageLoad: () => void }) {
  const [visibleUrl, setVisibleUrl] = useState('');
  // 처음부터 이미 받아져 있던(하이드레이션 전·캐시) 썸네일과 서명 URL 갱신으로 바뀐 썸네일은 걷힘 없이 바로
  const [instant, setInstant] = useState(false);
  // 로딩 효과: 보이는 중 → 걷히는 중 → 제거
  const [glowPhase, setGlowPhase] = useState<'on' | 'fading' | 'off'>('on');
  const glowFaded = useCallback(() => setGlowPhase('off'), []);
  const pendingUrl = url && url !== visibleUrl ? url : '';
  function reveal(image: HTMLImageElement, cached: boolean) {
    onImageLoad();
    if (visibleUrl || cached) { setInstant(true); if (!visibleUrl) setGlowPhase('off'); setVisibleUrl(pendingUrl); return; }
    const source = pendingUrl;
    afterDecode(image, () => { setVisibleUrl((current) => current || source); setGlowPhase((phase) => phase === 'on' ? 'fading' : phase); });
  }
  return <>
    {glowPhase !== 'off' && <PhotoGlow id={item.id} glow={item.glow} placeholder={item.placeholder} width={item.thumbnail_width} height={item.thumbnail_height} fading={glowPhase === 'fading'} onFaded={glowFaded} failed={failed} />}
    {/* img는 주소마다 유지한다 — 받아진 img가 같은 요소 그대로 pending → 보임으로 바뀌어야 걷힘 전환이 걸린다.
        격자는 커버 아래라 지연 로딩(미리 받기 링크가 안 붙어 첫 화면 커버 사진과 대역폭을 다투지 않는다) */}
    {visibleUrl && <img key={visibleUrl} loading="lazy" className={`album-image${instant ? ' album-image-no-transition' : ''}`} src={visibleUrl} alt="" width={item.thumbnail_width} height={item.thumbnail_height} />}
    {pendingUrl && <img key={pendingUrl} loading="lazy" className={`album-image album-image-pending${visibleUrl ? ' album-image-no-transition' : ''}`} src={pendingUrl} alt="" width={item.thumbnail_width} height={item.thumbnail_height} {...imageLoadHandlers((image, cached) => reveal(image, cached), onImageError)} />}
    <button type="button" className="album-view" aria-label={`앨범 사진 보기: ${publicPhotoLabel(item)}`} onClick={onView} />
  </>;
}

function GuestDetail({ slug, item, onClose }: { slug: string; item: PublicAlbumItem; onClose: () => void }) {
  const [renderedUrl, setRenderedUrl] = useState('');
  // 완성본 걷힘: 대기(효과) → 걷히는 중 → 효과 제거. cached면 효과 없이 바로
  const [loaded, setLoaded] = useState<false | 'fade' | 'cached'>(false);
  const [glowGone, setGlowGone] = useState(false);
  const glowFaded = useCallback(() => setGlowGone(true), []);
  const [error, setError] = useState('');
  const label = publicPhotoLabel(item);
  useEffect(() => {
    let cancelled = false;
    requestPublicImageUrls(slug, [item.id], 'rendered').then((urls) => {
      const url = urls.get(item.id);
      if (!url) throw new Error('완성본을 불러오지 못했습니다.');
      if (!cancelled) setRenderedUrl(url);
    }).catch(() => { if (!cancelled) setError('완성본을 불러오지 못했습니다.'); });
    return () => { cancelled = true; };
  }, [slug, item.id]);
  return <Dialog className="album-detail" isOpen onOpenChange={(open) => { if (!open) onClose(); }} width="min(1200px, 100dvw)" maxHeight="96dvh" style={{ width: 'min(1200px, var(--album-detail-width))', maxWidth: '100dvw', height: '92dvh' }} purpose="info">
    <DialogHeader title={label} onOpenChange={(open) => { if (!open) onClose(); }} />
    {error && <div role="status" aria-live="polite"><Banner status="error" title={error} container="section" /></div>}
    <div className="album-detail-image">
      {loaded !== 'cached' && !glowGone && <FittedPhotoGlow id={item.id} glow={item.glow} placeholder={item.placeholder} width={item.thumbnail_width} height={item.thumbnail_height} fading={loaded === 'fade'} onFaded={glowFaded} failed={Boolean(error)} />}
      {renderedUrl && <img src={renderedUrl} className={`album-detail-rendered${loaded ? '' : ' album-detail-pending'}${loaded === 'cached' ? ' album-detail-instant' : ''}`} alt={loaded ? `앨범 사진: ${label}` : ''} aria-hidden={loaded ? undefined : true} {...imageLoadHandlers((image, cached) => { if (cached) setLoaded('cached'); else afterDecode(image, () => setLoaded('fade')); }, () => setError('완성본을 불러오지 못했습니다.'))} />}
    </div>
  </Dialog>;
}

const EMPTY_ALBUM: GuestInitialAlbum = { items: [], urls: {} };

export function GuestAlbum({ slug, homeHref = '/', onSignIn, viewer = null, onSignOut, authMessage, initial: initialProp = null }: Props) {
  // 홈 프로필이 없으면 빈 앨범으로 시작하고 아무것도 받지 않는다
  const initial = slug === null ? initialProp ?? EMPTY_ALBUM : initialProp;
  const [pages, setPages] = useState<PublicAlbumItem[][]>(() => initial?.items.length ? [initial.items] : []);
  const [loading, setLoading] = useState(!initial);
  const [moreLoading, setMoreLoading] = useState(false);
  const [hasMore, setHasMore] = useState(initial ? initial.items.length === PUBLIC_ALBUM_PAGE_SIZE : false);
  const [offset, setOffset] = useState(initial?.items.length ?? 0);
  const [error, setError] = useState('');
  const [urls, setUrls] = useState<Record<string, string>>(() => ({ ...initial?.urls }));
  const [detailId, setDetailId] = useState<string | null>(null);
  const mounted = useRef(true);
  const retries = useRef(new Map<string, number>());
  // 재시도를 다 쓰고도 못 받은 썸네일 — 그 칸의 로딩 효과는 움직임을 멈춘다
  const [failedIds, setFailedIds] = useState<ReadonlySet<string>>(() => new Set());
  const items = useMemo(() => pages.flat(), [pages]);
  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const urlsRef = useRef<Record<string, string>>({ ...initial?.urls });
  // 서버가 첫 페이지를 줬으면 다시 받지 않는다(처음 마운트 때 한 번만 본다)
  const hasInitial = useRef(Boolean(initial));

  useEffect(() => {
    mounted.current = true;
    if (hasInitial.current || slug === null) return () => { mounted.current = false; };
    let cancelled = false;
    fetchPublicAlbumPage(slug, 0).then((page) => {
      if (cancelled) return;
      setPages(page.length ? [page] : []); setOffset(page.length); setHasMore(page.length === PUBLIC_ALBUM_PAGE_SIZE);
    }).catch((failure) => { if (!cancelled) setError(describeError(failure, '앨범을 불러오지 못했습니다.')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; mounted.current = false; };
  }, [slug]);

  const requestThumbnails = useCallback(async (ids: string[]) => {
    if (!ids.length || slug === null) return;
    try {
      const signed = await requestPublicImageUrls(slug, ids, 'thumbnail');
      for (const [id, url] of signed) urlsRef.current[id] = url;
      if (mounted.current) setUrls({ ...urlsRef.current });
    } catch (failure) { if (mounted.current) setError(describeError(failure, '앨범 이미지를 불러오지 못했습니다.')); }
  }, [slug]);
  useEffect(() => { void requestThumbnails(items.map((item) => item.id).filter((id) => !urlsRef.current[id])); }, [items, requestThumbnails]);
  useEffect(() => {
    const timer = window.setInterval(() => { void requestThumbnails(Object.keys(urlsRef.current)); }, THUMBNAIL_RENEW_MS);
    return () => window.clearInterval(timer);
  }, [requestThumbnails]);

  function retryImage(id: string) {
    const count = retries.current.get(id) ?? 0;
    if (count >= 2) { setError('앨범 이미지를 불러오지 못했습니다.'); setFailedIds((current) => current.has(id) ? current : new Set(current).add(id)); return; }
    retries.current.set(id, count + 1);
    delete urlsRef.current[id];
    void requestThumbnails([id]);
  }
  async function more() {
    if (moreLoading || slug === null) return;
    setMoreLoading(true); setError('');
    try {
      const page = await fetchPublicAlbumPage(slug, offset);
      if (!mounted.current) return;
      const seen = new Set(items.map((item) => item.id));
      const added = page.filter((item) => !seen.has(item.id));
      if (added.length) setPages((current) => [...current, added]);
      setOffset((current) => current + page.length); setHasMore(page.length === PUBLIC_ALBUM_PAGE_SIZE);
    } catch (failure) { if (mounted.current) setError(describeError(failure, '앨범을 더 불러오지 못했습니다.')); }
    finally { if (mounted.current) setMoreLoading(false); }
  }
  function renderPhoto(id: string) {
    const item = byId.get(id);
    if (!item) return null;
    return <GuestTile key={id} item={item} url={urls[id]} failed={failedIds.has(id)} onView={() => { setError(''); setDetailId(id); }} onImageError={() => retryImage(id)} onImageLoad={() => { retries.current.delete(id); setFailedIds((current) => current.has(id) ? new Set([...current].filter((value) => value !== id)) : current); }} />;
  }
  const detail = detailId ? byId.get(detailId) : undefined;
  return <VStack className="app-shell">
    {viewer && onSignOut ? <Header homeHref={homeHref} onSignOut={onSignOut} myAlbumHref={viewer.myAlbumHref} /> : <Header homeHref={homeHref} onSignIn={onSignIn} />}
    <VStack as="main" className="workspace">
      <Heading level={1} className="visually-hidden">앨범</Heading>
      <VStack role="status" aria-live="polite">{authMessage && <Banner status="error" title={authMessage} container="section" />}</VStack>
      <section className="album-section" aria-label="앨범">
        {error && <Banner status="error" title={error} container="section" />}
        {!loading && !error && !items.length && <Text as="p" type="supporting">공개된 사진이 없습니다.</Text>}
        <div className="album-pages">{pages.map((page, index) => <GuestPage key={index} items={page} renderPhoto={renderPhoto} />)}</div>
        {hasMore && <div className="album-more"><ActionButton label={moreLoading ? '불러오는 중...' : '더 보기'} isDisabled={moreLoading} onClick={() => { void more(); }} /></div>}
      </section>
    </VStack>
    {detail && slug !== null && <GuestDetail key={detail.id} slug={slug} item={detail} onClose={() => setDetailId(null)} />}
  </VStack>;
}
