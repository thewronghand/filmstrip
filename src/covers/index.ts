import { TakayamaCover } from '@/covers/001-takayama/Cover';
import type { CoverEntry } from '@/covers/types';

// 공개할 커버 순서. 비어 있으면 홈은 격자부터 보인다(그때는 app/layout.tsx의 커버 글꼴 미리 받기도 함께 정리).
export const COVERS: CoverEntry[] = [
  { id: '001-takayama', label: '다카야마 빨간불', bg: '#fcfcfc', ink: '#2a2622', aspect: 2005 / 3020, Art: TakayamaCover },
];
