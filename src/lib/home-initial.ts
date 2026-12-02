// 첫 화면 서버 렌더가 클라이언트에 넘기는 초기값(직렬화 가능한 값만). 서버·브라우저 공용 순수 모듈.
import type { AlbumItem } from '@/lib/album-gallery';
import type { PublicAlbumItem } from '@/lib/public-album';

/** 게스트 첫 페이지. urls는 사진 id → 썸네일 서명 URL(서명 실패한 사진은 빠지고 브라우저가 다시 받는다). */
export interface GuestInitialAlbum { items: PublicAlbumItem[]; urls: Record<string, string> }
/** 소유자 첫 페이지. urls는 썸네일 키 → 서명 URL. */
export interface OwnerInitialAlbum { items: AlbumItem[]; urls: Record<string, string> }

// album이 null이면 서버 조회가 실패한 것 — 브라우저가 지금처럼 API로 다시 받는다.
export type HomeInitial =
  | { mode: 'owner'; album: OwnerInitialAlbum | null }
  | { mode: 'guest'; authMessage: string; album: GuestInitialAlbum | null };

/** 로그인 판정 결과(상태 코드)와 주소의 auth_error로 게스트 화면 안내 문구를 정한다(예전 /api/auth/session 응답 처리와 같다). */
export function guestAuthMessage(status: number, authError: string | null): string {
  if (status === 403 || authError === 'forbidden') return '허용되지 않은 계정입니다.';
  if (authError === 'login') return '로그인하지 못했습니다. 다시 시도해 주세요.';
  if (status !== 401) return '로그인 상태를 확인할 수 없습니다.';
  return '';
}
