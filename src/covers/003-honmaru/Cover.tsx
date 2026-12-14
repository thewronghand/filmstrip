'use client';

import Image from 'next/image';
import type { CSSProperties } from 'react';
import type { CoverAssets } from '@/covers/assets';
import photo from './photo.jpg';
import { SHAPE_MASK } from './shape';
import styles from './Cover.module.css';

// 바탕·글자색은 커버 목록(@/covers/index.ts)의 bg·ink를 그대로 쓴다 — 대지 바깥 빈 영역과 같은 색
const BG = '#f1ece2';
const INK = '#2a2622';

const TITLE = '本丸御殿';
const DESC = ['名古屋城本丸御殿、玄関の唐破風。', '檜と金の飾り金具で、往時の姿に復元された。'];
const FOOT = 'MINOLTA CAPIOS 140 · KODAK ULTRAMAX 400 · 2026.11.07';

/** 003 — 나고야성 혼마루 고텐(本丸御殿) 현관의 가라하후(唐破風). NAGOYA 글자와 아래 세로 띠를 한 덩어리 실루엣으로 잘라 사진을 비춘다.
 *  Minolta Capios 140 / Kodak Ultramax 400, 2026.11.07 촬영. */
export function HonmaruCover({ active, priority }: { active: boolean; priority: boolean; assets: CoverAssets }) {
  const vars = { '--honmaru-bg': BG, '--honmaru-ink': INK, '--honmaru-mask': SHAPE_MASK } as CSSProperties;
  return <div className={styles.root} style={vars} data-on={active || undefined}>
    <div className={styles.shape}>
      <Image src={photo} alt="푸른 하늘 아래 금 장식이 달린 나고야성 혼마루 고텐 현관의 곡선 지붕(가라하후)" fill preload={priority} fetchPriority={priority ? 'high' : 'auto'} placeholder="blur" sizes="(max-aspect-ratio: 1/1) 90vw, 60vh" className={styles.photo} />
    </div>
    <p className="visually-hidden">NAGOYA</p>
    <p className={styles.title} lang="ja">{TITLE}</p>
    <p className={styles.desc} lang="ja">{DESC.map((line) => <span key={line}>{line}</span>)}</p>
    <p className={styles.foot}>{FOOT}</p>
  </div>;
}
