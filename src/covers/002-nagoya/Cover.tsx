'use client';

import Image from 'next/image';
import { useState } from 'react';
import { MINOLTA_LOGO_KEY, type CoverAssets } from '@/covers/assets';
import photo from './photo.jpg';
import tower from './tower.webp';
import styles from './Cover.module.css';

// 사진에서 뽑은 색(전망대 불빛·탑 조명·전광판·날짜 각인)
const PALETTE = ['#d2eae4', '#91bfb4', '#d4aab6', '#c4793f'];

/** 002 — 미라이 타워(옛 나고야 TV탑. 1954 완공, 180m, 사카에. 2021.5 중부전력 명명권으로 지금 이름, 2022.12 탑 최초 국가 중요문화재). Minolta Capios 140 / Kodak Ultramax 400, 2026.11.07 촬영. */
export function NagoyaCover({ active, priority, assets }: { active: boolean; priority: boolean; assets: CoverAssets }) {
  const logo = assets[MINOLTA_LOGO_KEY];
  const [logoFailed, setLogoFailed] = useState(false);
  const sizes = '(max-aspect-ratio: 1/1) 100vw, 67vh';
  return <div className={styles.root} data-on={active || undefined}>
    <Image src={photo} alt="밤하늘 아래 민트색 조명이 켜진 미라이 타워(옛 나고야 TV탑)" fill preload={priority} fetchPriority={priority ? 'high' : 'auto'} placeholder="blur" sizes={sizes} className={styles.photo} />
    <p className={styles.day}><b>NAGOYA, NIGHT TWO</b> —<br />MORNING SET · NAGOYA CASTLE · RAMEN AJISAI · BIKE TO SHICHIRI NO WATASHI · BOOKOFF · MISEN</p>
    {/* 프레임은 변 네 개 — 등장할 때 위→오른쪽→아래→왼쪽 순으로 선을 그어 나간다 */}
    <div className={styles.frame} aria-hidden="true"><span /><span /><span /><span /></div>
    {/* 배경을 뺀 탑 윗부분 — 프레임 위에 올려 프레임이 탑 뒤로 지나가게 한다 */}
    <Image src={tower} alt="" aria-hidden="true" fill sizes={sizes} className={styles.tower} />
    <div className={styles.text}>
      <p className={styles.title}>Mirai Tower</p>
      <p className={styles.mood}>{"'26 11 7 NO OBLIGATIONS"}</p>
      <p className={styles.sub}><span>FORMERLY NAGOYA TV TOWER</span><span>EST. 1954 · 180 M</span></p>
      <div className={styles.palette} aria-hidden="true">{PALETTE.map((color) => <span key={color} style={{ background: color }} />)}</div>
    </div>
    <p className={styles.foot}>
      {logo && !logoFailed
        ? <img src={logo} alt="Minolta" className={styles.logo} onError={() => setLogoFailed(true)} />
        : <strong className={styles.logoText}>MINOLTA</strong>}
      <span>Capios 140 · Kodak Ultramax 400 · 2026.11.07</span>
    </p>
  </div>;
}
