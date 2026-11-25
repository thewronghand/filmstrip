// 내보내기 플랫폼 판별과 폰용 저장·공유 도우미. 폰에서는 ZIP을 만들지 않는다.
import { downloadBlob } from '@/lib/download';

export type ExportPlatform = 'android' | 'ios' | 'desktop';
/** 공유 시트 한 번에 넘기는 최대 장수 */
export const SHARE_CHUNK_SIZE = 10;
/** 여러 JPEG를 받을 때 파일 사이 간격(브라우저 다중 다운로드 허용 프롬프트를 고려해 몰아 쏘지 않는다) */
export const DOWNLOAD_INTERVAL_MS = 400;

/**
 * iPadOS 데스크톱 모드(MacIntel + 터치)도 iOS로 본다.
 * UA에 Android가 없는 경우(데스크톱 사이트 요청 등)는 Client Hints 플랫폼이나 ARM Linux + 터치로 Android를 판별한다.
 * 터치 노트북(Windows·Mac·x86 Linux)은 데스크톱으로 둔다.
 */
export function exportPlatform(userAgent: string, platform: string, maxTouchPoints: number, clientHintsPlatform = ''): ExportPlatform {
  if (/Android/i.test(userAgent) || clientHintsPlatform === 'Android') return 'android';
  if (/iPhone|iPad|iPod/i.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1)) return 'ios';
  // ARM 크롬북(CrOS)은 데스크톱으로 둔다
  if (/^Linux (arm|aarch64)/i.test(platform) && maxTouchPoints > 1 && !/CrOS/.test(userAgent)) return 'android';
  return 'desktop';
}

/** navigator.userAgentData는 lib.dom에 없어 unknown에서 좁혀 읽는다. */
function readClientHintsPlatform(nav: Navigator): string {
  const data: unknown = Reflect.get(nav, 'userAgentData');
  if (!data || typeof data !== 'object' || !('platform' in data)) return '';
  return typeof data.platform === 'string' ? data.platform : '';
}

export function currentExportPlatform(): ExportPlatform {
  if (typeof navigator === 'undefined') return 'desktop';
  return exportPlatform(navigator.userAgent ?? '', navigator.platform ?? '', navigator.maxTouchPoints ?? 0, readClientHintsPlatform(navigator));
}

/** 파일 공유 함수가 둘 다 있는지만 본다(canShare 호출은 파일이 준비된 뒤). */
export function hasFileShare(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof navigator.canShare === 'function';
}

export function canShareFiles(files: File[]): boolean {
  if (!files.length || !hasFileShare()) return false;
  try { return navigator.canShare({ files }); } catch { return false; }
}

export function isAbortError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'name' in error && error.name === 'AbortError');
}

/** 앨범 단건 내보내기: 데스크톱은 다운로드, iOS는 공유, Android는 '저장'이면 다운로드·'공유'면 공유. */
export type AlbumExportIntent = 'save' | 'share';
export function albumExportAction(platform: ExportPlatform, intent: AlbumExportIntent): 'download' | 'share' {
  if (platform === 'desktop') return 'download';
  if (platform === 'ios') return 'share';
  return intent === 'save' ? 'download' : 'share';
}

/** 목록 일괄 내보내기 버튼: 데스크톱 ZIP 다운로드, Android 개별 다운로드와 공유, iOS 공유. 공유 버튼은 파일 공유를 지원할 때만. */
export function bulkExportActions(platform: ExportPlatform, fileShare: boolean): ('download' | 'share')[] {
  if (platform === 'desktop' || !fileShare) return ['download'];
  if (platform === 'android') return ['download', 'share'];
  return ['share'];
}

/** 격자 타일·상세의 내보내기 버튼: Android는 파일 공유를 지원하면 '저장'·'공유', 아니면 '저장'만. 그 밖은 '내보내기' 하나. */
export function singleExportButtons(platform: ExportPlatform, fileShare: boolean): AlbumExportIntent[] | null {
  if (platform !== 'android') return null;
  return fileShare ? ['save', 'share'] : ['save'];
}

/** 공유 결과에 따른 다음 단계: 취소면 같은 묶음을 그대로 두고, 성공·다운로드면 남은 묶음으로, 실패면 정리한다. */
export function afterShareOutcome(outcome: 'shared' | 'downloaded' | 'cancelled' | 'failed', hasRemaining: boolean): 'keep' | 'next' | 'clear' {
  if (outcome === 'cancelled') return 'keep';
  if (outcome === 'failed') return 'clear';
  return hasRemaining ? 'next' : 'clear';
}

/** 파일 출력 방식: 1장은 JPEG, 여러 장은 데스크톱만 ZIP, 폰은 JPEG를 한 장씩 받는다. */
export function fileOutputMode(platform: ExportPlatform, photoCount: number): 'zip' | 'jpeg' {
  return photoCount > 1 && platform === 'desktop' ? 'zip' : 'jpeg';
}

/** 이전 다운로드에서 interval이 지나기 전이면 기다렸다가 받는다. */
export function createSpacedDownloader(intervalMs = DOWNLOAD_INTERVAL_MS) {
  let last: number | null = null;
  return async (blob: Blob, name: string, isActive: () => boolean = () => true): Promise<boolean> => {
    const wait = last === null ? 0 : Math.max(0, last + intervalMs - Date.now());
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    if (!isActive()) return false;
    downloadBlob(blob, name);
    last = Date.now();
    return true;
  };
}

/** 폰용: 여러 JPEG를 짧은 간격으로 하나씩 다운로드한다. */
export async function downloadFilesSequentially(files: readonly { blob: Blob; name: string }[], isActive: () => boolean = () => true, intervalMs = DOWNLOAD_INTERVAL_MS): Promise<void> {
  const download = createSpacedDownloader(intervalMs);
  for (const file of files) {
    if (!(await download(file.blob, file.name, isActive))) return;
  }
}
