// 앨범 보기 선택(격자/목록) — 서버가 첫 화면을 같은 보기로 그리도록 쿠키에 둔다(서버·브라우저 공용 순수 모듈).
export type AlbumViewMode = 'grid' | 'list';
export const ALBUM_VIEW_COOKIE = 'filmstrip-album-view';
// 예전에는 localStorage에 뒀다 — 한 번 쿠키로 옮기고 지운다
const LEGACY_VIEW_STORAGE_KEY = 'filmstrip.album-view';
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

/** 쿠키 값 → 보기. 없거나 이상하면 격자. */
export function parseAlbumViewMode(value: string | null | undefined): AlbumViewMode {
  return value === 'list' ? 'list' : 'grid';
}

export function albumViewCookie(mode: AlbumViewMode): string {
  return `${ALBUM_VIEW_COOKIE}=${mode}; Path=/; Max-Age=${ONE_YEAR_SECONDS}; SameSite=Lax`;
}

/** 브라우저에서 보기 선택을 쿠키로 기억한다. 못 써도 전환은 된다. */
export function writeAlbumViewMode(mode: AlbumViewMode, target: { cookie: string } = document): void {
  try { target.cookie = albumViewCookie(mode); } catch { /* 기억하지 못해도 전환은 된다. */ }
}

function hasViewCookie(cookie: string): boolean {
  return cookie.split(';').some((part) => part.trim().startsWith(`${ALBUM_VIEW_COOKIE}=`));
}

/**
 * localStorage에 남은 예전 보기 선택을 한 번 쿠키로 옮긴다. 옮긴 값을 돌려준다(옮길 것이 없으면 null).
 * 쿠키가 이미 있으면 쿠키가 우선이고, 예전 값은 지우기만 한다.
 */
export function migrateLegacyAlbumViewMode(storage: Pick<Storage, 'getItem' | 'removeItem'>, target: { cookie: string }): AlbumViewMode | null {
  let legacy: string | null;
  try { legacy = storage.getItem(LEGACY_VIEW_STORAGE_KEY); } catch { return null; }
  if (legacy === null) return null;
  try { storage.removeItem(LEGACY_VIEW_STORAGE_KEY); } catch { /* 다음에 다시 옮긴다. */ }
  if (hasViewCookie(target.cookie)) return null;
  const mode = parseAlbumViewMode(legacy);
  writeAlbumViewMode(mode, target);
  return mode;
}
