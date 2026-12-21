// 사람별 앨범 링크(/u/<slug>) 공용 규칙 — 서버·브라우저 공용 순수 모듈. DB check(0008)와 같은 패턴이다.
export const PROFILE_SLUG_PATTERN = /^[a-z0-9][a-z0-9_-]{1,29}$/;

/** 프로필의 촬영 방식(0008 `profiles.mode`). digital이면 편집기·프리셋에서 필름 선택을 숨기고 디지털용 띠 구성으로 시작한다. */
export type ProfileMode = 'film' | 'digital';

/** 저장값을 촬영 방식으로 읽는다. 없거나 모르는 값은 film(지금 화면 그대로). */
export function parseProfileMode(value: unknown): ProfileMode {
  return value === 'digital' ? 'digital' : 'film';
}

export function isProfileSlug(value: unknown): value is string {
  return typeof value === 'string' && PROFILE_SLUG_PATTERN.test(value);
}

/** 그 사람 앨범의 주소. 홈 프로필은 `/`. */
export function profilePath(profile: { slug: string; isHome: boolean }): string {
  return profile.isHome ? '/' : `/u/${profile.slug}`;
}

/**
 * 로그인을 시작한 페이지를 OAuth 왕복 동안 담아 두는 쿠키(10분). redirectTo에 쿼리로 싣지 않는 이유:
 * Supabase 리다이렉트 허용 목록이 쿼리 붙은 주소와 안 맞으면 로그인 자체가 깨진다. 값은 `/`·`/u/<slug>`뿐이라 인코딩하지 않는다.
 */
export const LOGIN_NEXT_COOKIE = 'filmstrip_next';
export const LOGIN_NEXT_MAX_AGE = 600;

/** 로그인 뒤 돌아갈 주소. `/` 또는 `/u/<slug>`만 받고, 그 밖(다른 사이트·`//`·역슬래시·쿼리 등)은 `/`로. */
export function safeNextPath(value: string | null | undefined): string {
  if (value === '/') return value;
  if (typeof value === 'string' && value.startsWith('/u/') && isProfileSlug(value.slice(3))) return value;
  return '/';
}
