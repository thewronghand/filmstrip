import { TakayamaCover } from '@/covers/001-takayama/Cover';
import type { CoverEntry } from '@/covers/types';

// 공개할 커버 순서. 비어 있으면 홈은 격자부터 보인다.
export const COVERS: CoverEntry[] = [
  { id: '001-takayama', label: '다카야마 빨간불', bg: '#f7f5ef', ink: '#2a2622', aspect: 2005 / 3020, Art: TakayamaCover },
];
