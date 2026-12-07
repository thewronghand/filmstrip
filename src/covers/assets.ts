// 커버가 쓰는 R2 객체(브랜드 로고 등) 키. 로고는 상표라 레포에 커밋하지 않고(CLAUDE.md 규칙 2),
// 앨범에 이미 올려 둔 로고를 서버가 서명 URL로 내준다. 서버는 이 목록에 있는 키만 서명한다.

/** Minolta 검정 가로 로고(카메라 프리셋 Capios 140의 로고) */
export const MINOLTA_LOGO_KEY = '073d3601-521e-436c-b3ea-97c43b58b09a/logo/3ad6cf48-5f40-48e2-9d27-37ea739b2f7a.png';

export const COVER_ASSET_KEYS: readonly string[] = [MINOLTA_LOGO_KEY];

/** 키 → 서명 URL. 서명에 실패한 키는 빠진다(커버는 글자로 대신 그린다) */
export type CoverAssets = Record<string, string>;
