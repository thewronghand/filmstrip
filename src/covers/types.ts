import type { ComponentType } from 'react';

/** 커버 하나 = 사진과 디자인을 함께 담은 작품. src/covers/index.ts에 순서대로 등록한다. */
export interface CoverEntry {
  id: string;
  /** 스크린리더용 이름 */
  label: string;
  /** 커버 바탕색 — 빈 영역과 전환 바탕에도 쓴다(순수 #000·#fff 금지) */
  bg: string;
  /** 로고·번호 색 */
  ink: string;
  /** 3:4 대지 안에 그려지는 작품. 대지에 container-type이 걸려 있어 cqw 단위를 쓸 수 있다 */
  Art: ComponentType<{ active: boolean; priority: boolean }>;
}
