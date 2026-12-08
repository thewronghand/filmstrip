import type { ComponentType } from 'react';
import type { CoverAssets } from '@/covers/assets';

/** 커버 하나 = 사진과 디자인을 함께 담은 작품. src/covers/index.ts에 순서대로 등록한다. */
export interface CoverEntry {
  id: string;
  /** 스크린리더용 이름 */
  label: string;
  /** 커버 바탕색 — 빈 영역과 전환 바탕에도 쓴다(순수 #000·#fff 금지) */
  bg: string;
  /** 로고·번호 색 */
  ink: string;
  /** 대지 비율(폭/높이). 사진 비율을 그대로 쓴다 — 예: 3:4면 0.75 */
  aspect: number;
  /** 대지(aspect 비율) 안에 그려지는 작품. 대지에 container-type이 걸려 있어 cqw 단위를 쓸 수 있다 */
  Art: ComponentType<{ active: boolean; priority: boolean; assets: CoverAssets }>;
  /** 넓은 화면 오른쪽 면을 이 커버만의 작품으로 채울 때(없으면 공통 큰 로고). 오른쪽 면에도 container-type이 걸려 있다 */
  Side?: ComponentType<{ active: boolean }>;
}
