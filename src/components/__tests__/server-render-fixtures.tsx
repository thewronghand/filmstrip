// 서버 렌더(node 환경)와 하이드레이션(jsdom 환경) 테스트가 같은 트리를 쓰도록 모은 고정 데이터.
// node 테스트가 만든 HTML을 __server_html__/에 파일 스냅숏으로 남기고, jsdom 테스트가 그 HTML을 하이드레이션한다.
import { Providers } from '@/app/providers';
import { AlbumGrid } from '@/components/AlbumGrid';
import { GuestAlbum } from '@/components/GuestAlbum';
import type { AlbumItem } from '@/lib/album-gallery';
import type { Glow } from '@/lib/glow';
import type { PublicAlbumItem } from '@/lib/public-album';

export const SERVER_HTML_DIR = 'src/components/__tests__/__server_html__';

// 첫 사진에만 색 번짐을 둔다 — 번짐(id 고정 난수 스타일)이 있는 칸과 없는 칸(대체값은 마운트 후) 모두 하이드레이션을 확인한다
export const fixtureGlow: Glow = { v: 1, base: '#c8b89a', blobs: [{ c: '#d0603a', x: 0.3, y: 0.4, rx: 0.5, ry: 0.42, a: 12.5 }, { c: '#3a70d0', x: 0.7, y: 0.6, rx: 0.6, ry: 0.45, a: -30 }] };

const guestPhoto = (n: number): PublicAlbumItem => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, updated_at: '2026-11-24T00:00:00Z', taken_on: n === 1 ? '2026-10-01' : null,
  thumbnail_width: 300, thumbnail_height: 200, rendered_width: 3000, rendered_height: 2000, placeholder: null, glow: n === 1 ? fixtureGlow : null,
});
export const guestInitial = { items: [guestPhoto(1), guestPhoto(2)], urls: Object.fromEntries([1, 2].map((n) => [guestPhoto(n).id, `https://storage.test/${guestPhoto(n).id}`])) };
export function guestElement() { return <GuestAlbum slug="home" onSignIn={() => {}} authMessage="" initial={guestInitial} />; }

// 저장 시각은 UTC 20시(한국 시간 다음 날) — 서버·브라우저 시간대가 달라도 같은 날짜가 나와야 한다
const ownerItem = (n: number): AlbumItem => ({ id: `photo-${n}`, updated_at: '2026-11-23T20:00:00Z', original_key: `u/original/${n}.jpg`, rendered_key: `u/rendered/${n}.jpg`, thumbnail_key: `u/thumbnail/${n}.jpg`, thumbnail_width: 300 + n, thumbnail_height: 200, original_filename: `${n}.jpg`, placeholder: null, is_public: true, glow: n === 1 ? fixtureGlow : null });
export const ownerInitial = { items: [ownerItem(1), ownerItem(2), ownerItem(3)], urls: Object.fromEntries([1, 2, 3].map((n) => [`u/thumbnail/${n}.jpg`, `https://storage.test/${n}`])) };
const noop = () => {};
const ownerProps = { disabled: false, createDisabled: false, changes: [], onChangeHandled: noop, onCreate: noop, onOpen: async () => {}, onDeleted: noop, cameras: [], films: [] };
export function ownerElement(view: 'grid' | 'list' = 'grid') { return <Providers><AlbumGrid {...ownerProps} initialPage={ownerInitial} initialView={view} /></Providers>; }
