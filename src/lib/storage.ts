import type { StorageKind } from '@/lib/r2-validation';

interface UploadUrl { key: string; url: string; expiresIn: number }
interface DownloadUrls { urls: { key: string; url: string }[]; expiresIn: number }
export const UPLOAD_TIMEOUT_MS = 10 * 60 * 1000;
const pendingUploads = new Set<() => void>();
let uploadsEnabled = true;
let uploadGeneration = 0;

export class StorageRequestError extends Error {
  constructor(readonly status: number) { super('스토리지 요청에 실패했습니다.'); }
}

export function enableUploads(): void { uploadsEnabled = true; }
export function abortPendingUploads(): void {
  uploadsEnabled = false;
  uploadGeneration += 1;
  for (const abort of [...pendingUploads]) abort();
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!response.ok) throw new StorageRequestError(response.status);
  return await response.json() as T;
}

export async function requestUpload(kind: StorageKind, contentType: string, bytes: number): Promise<UploadUrl> {
  const generation = uploadGeneration;
  if (!uploadsEnabled) throw new Error('파일 업로드가 취소되었습니다.');
  const result = await post<UploadUrl>('/api/storage/upload-url', { kind, contentType, bytes });
  if (!uploadsEnabled || generation !== uploadGeneration) throw new Error('파일 업로드가 취소되었습니다.');
  return result;
}

export function putToR2(url: string, body: Blob, contentType: string, onProgress?: (percent: number) => void, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!uploadsEnabled || signal?.aborted) { reject(new Error('파일 업로드가 취소되었습니다.')); return; }
    const request = new XMLHttpRequest();
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      pendingUploads.delete(abort);
      signal?.removeEventListener('abort', abort);
      if (error) reject(error); else resolve();
    };
    const abort = () => { request.abort(); finish(new Error('파일 업로드가 취소되었습니다.')); };
    pendingUploads.add(abort);
    signal?.addEventListener('abort', abort, { once: true });
    try {
      request.open('PUT', url);
      request.timeout = UPLOAD_TIMEOUT_MS;
      request.setRequestHeader('Content-Type', contentType);
      request.upload.onprogress = (event) => {
        const total = event.lengthComputable ? event.total : body.size;
        if (total > 0) onProgress?.(Math.min(100, Math.round(event.loaded * 100 / total)));
      };
      request.onload = () => {
        if (request.status >= 200 && request.status < 300) { onProgress?.(100); finish(); }
        else finish(new Error('파일 업로드에 실패했습니다.'));
      };
      request.onerror = () => finish(new Error('파일 업로드에 실패했습니다.'));
      request.onabort = () => finish(new Error('파일 업로드가 취소되었습니다.'));
      request.ontimeout = () => finish(new Error('파일 업로드 시간이 초과되었습니다.'));
      onProgress?.(0);
      request.send(body);
    } catch { finish(new Error('파일 업로드에 실패했습니다.')); }
  });
}

export function requestDownloadUrls(keys: string[], filename?: string): Promise<DownloadUrls> {
  return post<DownloadUrls>('/api/storage/download-url', { keys, filename });
}

export async function deleteObjects(keys: string[]): Promise<void> {
  await post<{ deleted: boolean }>('/api/storage/delete', { keys });
}
