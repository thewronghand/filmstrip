// 사람별 앨범 링크(/u/<slug>) 공용 규칙 — 서버·브라우저 공용 순수 모듈. DB check(0008)와 같은 패턴이다.
export const PROFILE_SLUG_PATTERN = /^[a-z0-9][a-z0-9_-]{1,29}$/;

export function isProfileSlug(value: unknown): value is string {
  return typeof value === 'string' && PROFILE_SLUG_PATTERN.test(value);
}

/** 그 사람 앨범의 주소. 홈 프로필은 `/`. */
export function profilePath(profile: { slug: string; isHome: boolean }): string {
  return profile.isHome ? '/' : `/u/${profile.slug}`;
}

/** 로그인 뒤 돌아갈 주소. `/` 또는 `/u/<slug>`만 받고, 그 밖(다른 사이트·`//`·역슬래시·쿼리 등)은 `/`로. */
export function safeNextPath(value: string | null | undefined): string {
  if (value === '/') return value;
  if (typeof value === 'string' && value.startsWith('/u/') && isProfileSlug(value.slice(3))) return value;
  return '/';
}
