// iOS 공유(10장 단위)만 완성 JPEG를 미리 렌더해 보관하고, 파일·앨범은 한 장씩 처리한다. ZIP은 데스크톱 여러 장만.
import { Zip, ZipPassThrough } from 'fflate';
import { downloadBlob } from '@/lib/download';
import { createSpacedDownloader, currentExportPlatform, downloadFilesSequentially, fileOutputMode, hasFileShare, isAbortError, SHARE_CHUNK_SIZE, type ExportPlatform } from '@/lib/export-platform';
import type { ExportResult, SaveTargets } from '@/lib/save-targets';
import type { ZipRequest, ZipResponse } from '@/lib/zip.worker';

export interface ExportImage { name: string; blob: Blob }
export interface ExportBundle { files: File[]; zipName: string }

const ZIP_RESPONSE_TIMEOUT_MS = 30_000;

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

/** 편집기 저장에서 공유 시트를 쓰는 경우: iOS + 파일 공유 지원. 장수와 무관하게 10장씩 미리 렌더한다. */
export function shouldPreRenderForShare(platform: ExportPlatform = currentExportPlatform()): boolean {
  return platform === 'ios' && hasFileShare();
}

/** 완성된 ZIP 청크만 보관한다. 워커 실패 시 이 청크의 JPEG 바이트를 이용해 메인에서 이어 만든다. */
export class StreamingZip {
  private chunks: Uint8Array<ArrayBuffer>[] = [];
  private entries: { name: string; data: Uint8Array<ArrayBuffer> }[] = [];
  private worker: Worker | null = null;
  private zip: Zip | null = null;
  private pending: { resolve: () => void; reject: (error: Error) => void } | null = null;
  private payload: Uint8Array<ArrayBuffer> | null = null;
  private failed: Error | null = null;

  static async create(): Promise<StreamingZip> {
    const stream = new StreamingZip();
    if (typeof Worker === 'function') {
      try { await stream.startWorker(); return stream; }
      catch { stream.stopWorker(); }
    }
    stream.startFallback();
    return stream;
  }

  private async startWorker(): Promise<void> {
    const worker = new Worker(new URL('./zip.worker.ts', import.meta.url), { type: 'module' });
    this.worker = worker;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('ZIP 워커를 시작하지 못했습니다.')), 5000);
      worker.onmessage = (event: MessageEvent<ZipResponse>) => {
        if (event.data.type === 'ready') { clearTimeout(timer); resolve(); }
        else if (event.data.type === 'error') { clearTimeout(timer); reject(new Error(event.data.message)); }
      };
      worker.onerror = worker.onmessageerror = () => { clearTimeout(timer); reject(new Error('ZIP 워커를 시작하지 못했습니다.')); };
    });
    worker.onmessage = (event: MessageEvent<ZipResponse>) => {
      if (this.worker !== worker) return;
      const message = event.data;
      if (message.type === 'chunk') {
        const bytes = new Uint8Array(message.data);
        this.chunks.push(bytes);
        if (message.payload) this.payload = bytes;
      } else if (message.type === 'added' || message.type === 'done') {
        this.pending?.resolve(); this.pending = null;
      } else if (message.type === 'error') this.workerFailed(new Error(message.message));
    };
    worker.onerror = worker.onmessageerror = () => { if (this.worker === worker) this.workerFailed(new Error('ZIP 워커가 중단됐습니다.')); };
  }

  private workerFailed(error: Error) {
    this.failed = error;
    this.pending?.reject(error);
    this.pending = null;
    this.stopWorker();
  }

  private stopWorker() {
    const worker = this.worker;
    this.worker = null;
    if (worker) { worker.onmessage = null; worker.onerror = null; worker.onmessageerror = null; worker.terminate(); }
  }

  private startFallback() {
    this.chunks = [];
    this.zip = new Zip((error, chunk) => {
      if (error) throw error;
      this.chunks.push(chunk as Uint8Array<ArrayBuffer>);
    });
    for (const entry of this.entries) this.addToFallback(entry.name, entry.data);
    this.entries = [];
  }

  private addToFallback(name: string, data: Uint8Array<ArrayBuffer>) {
    const entry = new ZipPassThrough(name);
    this.zip!.add(entry);
    entry.push(data, true);
  }

  private async send(message: ZipRequest, transfer: Transferable[] = []): Promise<void> {
    if (this.failed) throw this.failed;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => this.workerFailed(new Error('ZIP 워커 응답 시간이 초과됐습니다.')), ZIP_RESPONSE_TIMEOUT_MS);
      this.pending = {
        resolve: () => { clearTimeout(timer); resolve(); },
        reject: (error) => { clearTimeout(timer); reject(error); },
      };
      try { this.worker!.postMessage(message, transfer); }
      catch (error) { this.workerFailed(error instanceof Error ? error : new Error('ZIP 워커에 전송하지 못했습니다.')); }
    });
  }

  async add(name: string, blob: Blob): Promise<void> {
    if (!this.worker) {
      if (!this.zip) this.startFallback();
      this.addToFallback(name, new Uint8Array(await blob.arrayBuffer())); return;
    }
    const checkpoint = this.chunks.length;
    this.payload = null;
    try {
      const data = await blob.arrayBuffer();
      await this.send({ type: 'add', name, data }, [data]);
      if (!this.payload) throw new Error('ZIP 이미지 데이터를 받지 못했습니다.');
      this.entries.push({ name, data: this.payload });
      this.payload = null;
    } catch {
      this.chunks.length = checkpoint;
      this.payload = null;
      this.stopWorker();
      this.startFallback();
      this.addToFallback(name, new Uint8Array(await blob.arrayBuffer()));
    }
  }

  async finish(): Promise<Blob> {
    if (this.worker) {
      const checkpoint = this.chunks.length;
      try { await this.send({ type: 'end' }); }
      catch {
        this.chunks.length = checkpoint;
        this.stopWorker();
        this.startFallback();
        this.zip!.end();
      }
    } else {
      if (!this.zip) this.startFallback();
      this.zip!.end();
    }
    this.stopWorker();
    const blob = new Blob(this.chunks, { type: 'application/zip' });
    this.chunks = []; this.entries = []; this.zip = null;
    return blob;
  }

  dispose() { this.stopWorker(); this.chunks = []; this.entries = []; this.zip = null; this.payload = null; }
}

/** zipName: 데스크톱 여러 장 ZIP 이름(없으면 기존 `filmstrip-날짜.zip`, 끝날 때 시각 기준) */
export async function createFileOutput(photoCount: number, isActive: () => boolean = () => true, platform: ExportPlatform = currentExportPlatform(), zipName?: string): Promise<{
  add: (name: string, blob: Blob) => Promise<void>;
  finish: (onCompress?: () => void) => Promise<void>;
  dispose: () => void;
}> {
  const zip = fileOutputMode(platform, photoCount) === 'zip' ? await StreamingZip.create() : null;
  // 폰은 JPEG를 한 장씩, 앞 다운로드와 간격을 두고 받는다
  const download = createSpacedDownloader();
  let added = 0;
  return {
    async add(name, blob) {
      if (!isActive()) return;
      if (zip) await zip.add(name, blob);
      else if (!(await download(blob, name, isActive))) return;
      if (isActive()) added++;
    },
    async finish(onCompress) {
      if (zip && added && isActive()) {
        onCompress?.();
        const archive = await zip.finish();
        if (isActive()) downloadBlob(archive, zipName ?? zipFilename());
      }
    },
    dispose() { zip?.dispose(); },
  };
}

async function downloadBundle(bundle: ExportBundle, platform: ExportPlatform, onCompress?: () => void, isActive: () => boolean = () => true): Promise<ExportResult> {
  if (bundle.files.length === 1) { downloadBlob(bundle.files[0], bundle.files[0].name); return 'downloaded'; }
  if (fileOutputMode(platform, bundle.files.length) === 'jpeg') {
    // 팝오버가 닫히면 남은 다운로드를 멈춘다
    await downloadFilesSequentially(bundle.files.map((file) => ({ blob: file, name: file.name })), isActive);
    return 'downloaded';
  }
  const zip = await StreamingZip.create();
  try {
    for (const file of bundle.files) await zip.add(file.name, file);
    onCompress?.();
    downloadBlob(await zip.finish(), bundle.zipName);
    return 'downloaded';
  } finally { zip.dispose(); }
}

/** 클릭 처리 중 호출: 공유 또는 다운로드를 시작한 다음 앨범 업로드를 시작한다. */
export function startBatchSave<T>(targets: SaveTargets, bundle: ExportBundle | null, uploadAlbum: () => Promise<T>, onCompress?: () => void, platform: ExportPlatform = currentExportPlatform(), isActive: () => boolean = () => true): {
  exportResult: Promise<ExportResult>; albumResult: Promise<T> | null;
} {
  const exportResult = targets.file && bundle ? exportBatch(bundle, onCompress, platform, isActive) : Promise.resolve('skipped' as const);
  let albumResult: Promise<T> | null = null;
  if (targets.album) {
    try { albumResult = uploadAlbum(); } catch (error) { albumResult = Promise.reject(error); }
  }
  return { exportResult, albumResult };
}

// 공유 실패(취소 제외) 폴백: 데스크톱은 여러 장 ZIP, 폰은 JPEG 개별 다운로드
export function exportBatch(bundle: ExportBundle, onCompress?: () => void, platform: ExportPlatform = currentExportPlatform(), isActive: () => boolean = () => true): Promise<ExportResult> {
  const download = () => downloadBundle(bundle, platform, onCompress, isActive);
  const fallback = (error: unknown): Promise<ExportResult> => {
    if (isAbortError(error)) return Promise.resolve('cancelled');
    return download();
  };
  let canShare = false;
  if (shouldPreRenderForShare(platform) && bundle.files.length <= SHARE_CHUNK_SIZE) {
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
