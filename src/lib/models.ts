import type { StripDesign } from '@/lib/strip-design';

export interface Camera {
  id: string;
  brand: string;
  model: string;
  lens: string;
  logoId?: string;
  /** 자동 노출(똑딱이) 카메라. 없으면 꺼짐 */
  autoExposure?: boolean;
  /** 자동 노출일 때 띠에 쓸 조리개 스펙(자유 입력, 예 F3.5). 없으면 빈 값 */
  apertureSpec?: string;
  /** 자동 노출일 때 띠에 쓸 셔터 스펙(자유 입력, 예 1/60–1/500s). 없으면 빈 값 */
  shutterSpec?: string;
}

export interface Film {
  id: string;
  brand: string;
  name: string;
  iso: number;
  logoId?: string;
}

export interface StoredLogo {
  id: string;
  blob: Blob;
  sourceUrl: string;
  title: string;
}

export interface PresetData {
  cameras: Camera[];
  films: Film[];
  logos: StoredLogo[];
  /** 내 띠 디자인(백업·복원용). 없으면 디자인을 건드리지 않는다(구버전 백업) */
  designs?: StripDesign[];
}
