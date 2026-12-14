import { TakayamaCover } from '@/covers/001-takayama/Cover';
import { NagoyaCover } from '@/covers/002-nagoya/Cover';
import { NagoyaSide } from '@/covers/002-nagoya/Side';
import { HONMARU_BG, HONMARU_INK, HonmaruCover } from '@/covers/003-honmaru/Cover';
import type { CoverEntry } from '@/covers/types';

// 공개할 커버 순서. 비어 있으면 홈은 격자부터 보인다(그때는 app/layout.tsx의 커버 글꼴 미리 받기도 함께 정리).
export const COVERS: CoverEntry[] = [
  { id: '001-takayama', label: '다카야마 빨간불', bg: '#fcfcfc', ink: '#2a2622', aspect: 2005 / 3020, Art: TakayamaCover },
  { id: '002-nagoya', label: '미라이 타워', bg: '#fcfcfc', ink: '#2a2622', aspect: 2005 / 3024, Art: NagoyaCover, Side: NagoyaSide },
  { id: '003-honmaru', label: '혼마루 고텐 가라하후', bg: HONMARU_BG, ink: HONMARU_INK, aspect: 2 / 3, Art: HonmaruCover },
];
