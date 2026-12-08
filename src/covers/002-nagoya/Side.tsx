import type { CSSProperties } from 'react';
import { CoverWordmark } from '@/components/CoverWordmark';
import styles from './Cover.module.css';

const SLOGAN = ['Film keeps no EXIF.', 'So we write it down.'];

/** 002 넓은 화면 오른쪽 면 — 사진에 붙여 세운 큰 'filmstrip.'과 앱 슬로건(등장할 때 타자기처럼 한 글자씩 찍힌다) */
export function NagoyaSide({ active }: { active: boolean }) {
  let typed = 0;
  return <div className={styles.side} data-on={active || undefined}>
    <CoverWordmark className={styles.mark} />
    <div className={styles.note}>
      <p className={styles.noteLabel}>CAPTIONS FOR FILM SCANS</p>
      <p className={styles.noteText}>
        <span className="visually-hidden">{SLOGAN.join(' ')}</span>
        <span aria-hidden="true">
          {SLOGAN.map((line, row) => <span key={row}>
            {row > 0 && <br />}
            {Array.from(line, (char) => <span key={typed} className={styles.typed} style={{ '--char': typed++ } as CSSProperties}>{char}</span>)}
          </span>)}
          <span className={styles.caret} style={{ '--char': typed } as CSSProperties} />
        </span>
      </p>
    </div>
  </div>;
}
