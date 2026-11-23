// 파일 내보내기는 클릭에서 동기 공유하려고 완성 JPEG를 모으고, 앨범만 저장할 때는 한 장씩 처리한다.
// 폰 공유는 최대 10장이며, 파일 내보내기의 JPEG 전체 용량에는 별도 상한이 없다.
import { isMobileShareDevice } from '@/lib/album-gallery';
import { downloadBlob } from '@/lib/download';
import type { ExportResult, SaveTargets } from '@/lib/save-targets';
import { compressZipEntries, type ZipEntry, type ZipRequest, type ZipResponse } from '@/lib/zip.worker';

export interface ExportImage { name: string; blob: Blob }
export interface ExportBundle { files: File[]; zipName: string }

export function uniqueExportNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const safe = name.replace(/[\u0000-\u001f\u007f/\\]/g, '_').trim();
    const base = safe.replace(/\.[^.]+$/, '').trim() || 'photo';
    let candidate = `${base}-filmstrip.jpg`;
    let suffix = 2;
    while (used.has(candidate.toLocaleLowerCase())) candidate = `${base}-filmstrip-${suffix++}.jpg`;
    used.add(candidate.toLocaleLowerCase());
    return candidate;
  });
}

export function zipFilename(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `filmstrip-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}.zip`;
}

// File 생성은 동기적으로 끝나므로 호출자가 같은 클릭에서 바로 공유할 수 있다.
export function createExportBundle(images: readonly ExportImage[]): ExportBundle {
  const names = uniqueExportNames(images.map((image) => image.name));
  return { files: images.map((image, i) => new File([image.blob], names[i], { type: 'image/jpeg' })), zipName: zipFilename() };
}

async function readEntries(files: readonly File[]): Promise<ZipEntry[]> {
  const entries: ZipEntry[] = [];
  for (const file of files) entries.push({ name: file.name, data: await file.arrayBuffer() });
  return entries;
}

async function zipInWorker(files: readonly File[]): Promise<Uint8Array> {
  const worker = new Worker(new URL('./zip.worker.ts', import.meta.url), { type: 'module' });
  let startupTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    const ready = new Promise<void>((resolve, reject) => {
      startupTimer = setTimeout(() => reject(new Error('ZIP 워커를 시작하지 못했습니다.')), 5000);
      worker.onmessage = (event: MessageEvent<ZipResponse>) => {
        if ('ready' in event.data) { clearTimeout(startupTimer); resolve(); }
      };
      worker.onerror = () => { clearTimeout(startupTimer); reject(new Error('ZIP 워커를 시작하지 못했습니다.')); };
    });
    const [entries] = await Promise.all([readEntries(files), ready]);
    return await new Promise((resolve, reject) => {
      worker.onmessage = (event: MessageEvent<ZipResponse>) => {
        if ('error' in event.data) reject(new Error(event.data.error));
        else if ('data' in event.data) resolve(new Uint8Array(event.data.data));
      };
      worker.onerror = () => reject(new Error('ZIP을 만들지 못했습니다.'));
      worker.onmessageerror = () => reject(new Error('ZIP을 만들지 못했습니다.'));
      worker.postMessage({ type: 'filmstrip-zip', entries } satisfies ZipRequest, entries.map((entry) => entry.data));
    });
  } finally { clearTimeout(startupTimer); worker.terminate(); }
}

export async function createZip(files: readonly File[]): Promise<Blob> {
  let bytes: Uint8Array;
  if (typeof Worker === 'function') {
    try { bytes = await zipInWorker(files); }
    catch { bytes = await compressZipEntries(await readEntries(files)); }
  } else bytes = await compressZipEntries(await readEntries(files));
  return new Blob([bytes as BlobPart], { type: 'application/zip' });
}

export function isMobileDevice(): boolean {
  return isMobileShareDevice(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);
}

/** 클릭 처리 중 호출: 공유 또는 다운로드를 시작한 다음 앨범 업로드를 시작한다. */
export function startBatchSave<T>(targets: SaveTargets, bundle: ExportBundle | null, uploadAlbum: () => Promise<T>, onCompress?: () => void): {
  exportResult: Promise<ExportResult>; albumResult: Promise<T> | null;
} {
  const exportResult = targets.file && bundle ? exportBatch(bundle, onCompress) : Promise.resolve('skipped' as const);
  let albumResult: Promise<T> | null = null;
  if (targets.album) {
    try { albumResult = uploadAlbum(); } catch (error) { albumResult = Promise.reject(error); }
  }
  return { exportResult, albumResult };
}

export function exportBatch(bundle: ExportBundle, onCompress?: () => void): Promise<ExportResult> {
  function download(): Promise<ExportResult> {
    if (bundle.files.length === 1) {
      try { downloadBlob(bundle.files[0], bundle.files[0].name); return Promise.resolve('downloaded'); }
      catch (error) { return Promise.reject(error); }
    }
    onCompress?.();
    return createZip(bundle.files).then((blob) => { downloadBlob(blob, bundle.zipName); return 'downloaded' as const; });
  }
  const fallback = (error: unknown): Promise<ExportResult> => {
    if (error && typeof error === 'object' && 'name' in error && error.name === 'AbortError') return Promise.resolve('cancelled');
    return download();
  };
  let canShare = false;
  if (isMobileDevice() && bundle.files.length <= 10 && typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
    try { canShare = navigator.canShare({ files: bundle.files }); } catch { /* 파일로 받는다. */ }
  }
  if (canShare) {
    try {
      // 완료 클릭과 같은 호출 스택에서, 어떤 await보다 먼저 실행한다.
      return navigator.share({ files: bundle.files }).then(() => 'shared' as const, fallback);
    } catch (error) { return fallback(error); }
  }
  return download();
}
