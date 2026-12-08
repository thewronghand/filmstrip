import type { CSSProperties } from 'react';
import { CoverWordmark } from '@/components/CoverWordmark';
import { Typed } from '@/covers/Typed';
import styles from './Cover.module.css';

const LABEL = 'CAPTIONS FOR FILM SCANS';
const SLOGAN = ['Film keeps no EXIF.', 'So we write it down.'];

/** 002 넓은 화면 오른쪽 면 — 사진에 붙여 세운 큰 'filmstrip.'과 앱 슬로건(등장할 때 타자기처럼 한 글자씩 찍힌다) */
export function NagoyaSide({ active }: { active: boolean }) {
  return <div className={styles.side} data-on={active || undefined}>
    <CoverWordmark className={styles.mark} />
    <div className={styles.note}>
      <p className={styles.noteLabel}><span className="visually-hidden">{LABEL}</span><Typed text={LABEL} className={styles.typed} /></p>
      <p className={styles.noteText}>
        <span className="visually-hidden">{SLOGAN.join(' ')}</span>
        <Typed text={SLOGAN[0]} className={styles.typed} /><br />
        <Typed text={SLOGAN[1]} from={SLOGAN[0].length} className={styles.typed} />
        <span className={styles.caret} aria-hidden="true" style={{ '--char': SLOGAN[0].length + SLOGAN[1].length } as CSSProperties} />
      </p>
    </div>
  </div>;
}
