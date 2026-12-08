import { CoverWordmark } from '@/components/CoverWordmark';
import styles from './Cover.module.css';

/** 002 넓은 화면 오른쪽 면 — 사진에 붙여 세운 큰 'filmstrip.'과 앱 슬로건 */
export function NagoyaSide() {
  return <div className={styles.side}>
    <CoverWordmark className={styles.mark} />
    <div className={styles.note}>
      <p className={styles.noteLabel}>CAPTIONS FOR FILM SCANS</p>
      <p className={styles.noteText}>Film keeps no EXIF.<br />So we write it down.</p>
    </div>
  </div>;
}
