'use client';

import { CloudIcon } from '@heroicons/react/24/outline';
import Image from 'next/image';
import { useState } from 'react';
import '@fontsource-variable/newsreader/opsz.css';
import '@fontsource/shippori-mincho/japanese-800.css';
import { MINOLTA_LOGO_KEY, type CoverAssets } from '@/covers/assets';
import photo from './photo.jpg';
import styles from './Cover.module.css';

// 사진에서 뽑은 색(신호등·단풍·대나무·숲·하늘)
const PALETTE = ['#da2406', '#a5603b', '#9c8747', '#273716', '#e3e7e9'];

/**
 * 001 — 다카야마 빨간불. Minolta Capios 140 / Kodak Ultramax 400, 2026.11.09 촬영.
 * 날씨: Open-Meteo 과거 기상(재분석 모델, 36.146N 137.252E) 2026-11-09 — 흐림, 오전·오후 한때 이슬비, 최저 5.4° 최고 12.6°, 강수 0.6mm.
 */
export function TakayamaCover({ priority, assets }: { active: boolean; priority: boolean; assets: CoverAssets }) {
  const logo = assets[MINOLTA_LOGO_KEY];
  const [logoFailed, setLogoFailed] = useState(false);
  return <div className={styles.root}>
    <Image src={photo} alt="단풍 든 숲 앞 빨간 신호등과 歩車分離式 표지" fill preload={priority} fetchPriority={priority ? 'high' : 'auto'} placeholder="blur" sizes="(max-aspect-ratio: 1/1) 100vw, 67vh" className={styles.photo} />
    <div className={styles.board} aria-hidden="true">
      <div>
        <p className={styles.label}>COLOR</p>
        <div className={styles.swatches}>{PALETTE.map((color) => <span key={color} className={styles.swatch} style={{ background: color }} />)}</div>
        <div className={styles.hexes}>{PALETTE.map((color) => <span key={color}>{color.toUpperCase()}</span>)}</div>
      </div>
      <div>
        <p className={styles.label}>TYPOGRAPHY</p>
        <p className={styles.typeName}>Newsreader</p>
        <p className={styles.typeNote}>Shippori Mincho <span lang="ja" className={styles.typeKanji}>高山</span></p>
      </div>
    </div>
    <div className={styles.card}>
      <div className={styles.window}><span className={styles.kanji} lang="ja">高山</span></div>
      <div className={styles.text}>
        <p className={styles.kicker} lang="ja">歩車分離式 · HIDA-TAKAYAMA</p>
        <p className={styles.title}>takayama</p>
        <p className={styles.blurb}>A former castle town in the mountains of Hida, Gifu. Dark-timbered merchant houses from the Edo period still line the old Sanmachi streets, where sake breweries hang cedar balls above their doors. By early November the maples on the surrounding hills have turned.</p>
        <div className={styles.weather}>
          <CloudIcon className={styles.cloud} aria-hidden="true" />
          <p className={styles.temp}>12<span>°C</span></p>
          <p className={styles.condition}>Cloudy<span>Drizzle 0.6mm · L 5° H 13°</span></p>
        </div>
        <p className={styles.meta}>
          {logo && !logoFailed
            ? <img src={logo} alt="Minolta" className={styles.logo} onError={() => setLogoFailed(true)} />
            : <strong className={styles.logoText}>MINOLTA</strong>}
          <span>Capios 140 · Kodak Ultramax 400</span>
          <span className={styles.date}>2026.11.09</span>
        </p>
      </div>
    </div>
  </div>;
}
