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

// 화면 표시용 서명 URL을 만료 전까지 재사용한다 — 같은 URL이어야 브라우저 캐시가 맞아 다시 열 때 재다운로드하지 않는다.
// 객체 키는 다시 저장하면 바뀌므로(이전 객체는 삭제) 키 단위 캐시가 낡은 이미지를 보여 주지 않는다.
const DISPLAY_URL_MARGIN_MS = 5 * 60 * 1000;
const displayUrls = new Map<string, { url: string; expiresAt: number }>();
export async function requestDisplayUrl(key: string, now: () => number = Date.now): Promise<string> {
  const cached = displayUrls.get(key);
  if (cached && cached.expiresAt > now()) return cached.url;
  const { urls, expiresIn } = await requestDownloadUrls([key]);
  const url = urls.find((entry) => entry.key === key)?.url;
  if (!url) throw new Error('이미지 주소가 없습니다.');
  displayUrls.set(key, { url, expiresAt: now() + expiresIn * 1000 - DISPLAY_URL_MARGIN_MS });
  return url;
}
export function clearDisplayUrls(): void { displayUrls.clear(); }

export async function deleteObjects(keys: string[]): Promise<void> {
  await post<{ deleted: boolean }>('/api/storage/delete', { keys });
}
