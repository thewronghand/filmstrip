// 첫 화면 서버 렌더가 클라이언트에 넘기는 초기값(직렬화 가능한 값만). 서버·브라우저 공용 순수 모듈.
import type { AlbumItem } from '@/lib/album-gallery';
import type { ProfileMode } from '@/lib/profile';
import type { PublicAlbumItem } from '@/lib/public-album';

/** 게스트 첫 페이지. urls는 사진 id → 썸네일 서명 URL(서명 실패한 사진은 빠지고 브라우저가 다시 받는다). */
export interface GuestInitialAlbum { items: PublicAlbumItem[]; urls: Record<string, string> }
/** 소유자 첫 페이지. urls는 썸네일 키 → 서명 URL. */
export interface OwnerInitialAlbum { items: AlbumItem[]; urls: Record<string, string> }

/** 지금 보는 앨범 페이지. slug는 그 주인의 링크 이름(홈 프로필이 아직 없으면 null — 공개 사진을 받지 않는다), isHome은 `/` 페이지인지. */
export interface AlbumPageInfo { slug: string | null; isHome: boolean; /** 홈 프로필 조회가 실패함(slug null과 함께) — 빈 앨범 대신 오류를 보인다 */ unavailable?: boolean }
/** 다른 사람 페이지를 보는 로그인한 허용 계정. myAlbumHref는 자기 앨범 주소(프로필이 없으면 null). */
export interface AlbumViewer { myAlbumHref: string | null }

// album이 null이면 서버 조회가 실패한 것 — 브라우저가 지금처럼 API로 다시 받는다.
// owner: 이 페이지 주인이 로그인함(photographer는 그 프로필의 촬영자 기본값, profileMode는 그 프로필의 필름/디지털). guest: 비로그인·허용 안 된 계정·다른 허용 계정(viewer).
export type HomeInitial =
  | { mode: 'owner'; page: AlbumPageInfo; photographer: string; profileMode: ProfileMode; album: OwnerInitialAlbum | null }
  | { mode: 'guest'; page: AlbumPageInfo; authMessage: string; viewer: AlbumViewer | null; album: GuestInitialAlbum | null };

/** 로그인한 허용 계정 자기 프로필(RLS로 읽은 자기 행). */
export interface OwnProfile { slug: string; photographer: string; isHome: boolean; mode: ProfileMode }

/** 이 페이지의 주인인지: slug가 같거나, `/` 페이지이고 자기 프로필이 홈 프로필일 때. */
export function ownsAlbumPage(own: OwnProfile | null, page: AlbumPageInfo): boolean {
  if (!own) return false;
  return (page.isHome && own.isHome) || (page.slug !== null && own.slug === page.slug);
}

/** 로그인 판정 결과(상태 코드)와 주소의 auth_error로 게스트 화면 안내 문구를 정한다(예전 /api/auth/session 응답 처리와 같다). */
export function guestAuthMessage(status: number, authError: string | null): string {
  if (status === 403 || authError === 'forbidden') return '허용되지 않은 계정입니다.';
  if (authError === 'login') return '로그인하지 못했습니다. 다시 시도해 주세요.';
  if (status !== 401) return '로그인 상태를 확인할 수 없습니다.';
  return '';
}
