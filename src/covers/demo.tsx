'use client';

import type { CoverEntry } from '@/covers/types';

// 개발 전용(?coverDemo) — 화면 틀·전환 확인용 색 대지. 사진 없음.
function DemoArt({ text, ink }: { text: string; ink: string }) {
  return <div style={{ position: 'absolute', inset: '4cqw', border: `0.6cqw solid ${ink}`, display: 'flex', alignItems: 'flex-end', padding: '5cqw', color: ink, fontSize: '22cqw', fontWeight: 900, lineHeight: 0.85, letterSpacing: '-0.06em' }}>{text}</div>;
}

export const DEMO_COVERS: CoverEntry[] = [
  { id: 'demo-a', label: '시험 커버 1', bg: '#efe4c8', ink: '#2b241c', aspect: 3 / 4, Art: () => <DemoArt text="ONE" ink="#2b241c" /> },
  { id: 'demo-b', label: '시험 커버 2', bg: '#1f2a33', ink: '#e9e2d0', aspect: 2 / 3, Art: () => <DemoArt text="TWO" ink="#e9e2d0" /> },
];
