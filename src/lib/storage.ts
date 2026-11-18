import type { StorageKind } from '@/lib/r2-validation';

interface UploadUrl { key: string; url: string; expiresIn: number }
interface DownloadUrls { urls: { key: string; url: string }[]; expiresIn: number }

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error('스토리지 요청에 실패했습니다.');
  return await response.json() as T;
}

export function requestUpload(kind: StorageKind, contentType: string, bytes: number): Promise<UploadUrl> {
  return post<UploadUrl>('/api/storage/upload-url', { kind, contentType, bytes });
}

export async function putToR2(url: string, body: Blob, contentType: string): Promise<void> {
  const response = await fetch(url, { method: 'PUT', headers: { 'Content-Type': contentType }, body });
  if (!response.ok) throw new Error('파일 업로드에 실패했습니다.');
}

export function requestDownloadUrls(keys: string[], filename?: string): Promise<DownloadUrls> {
  return post<DownloadUrls>('/api/storage/download-url', { keys, filename });
}

export async function deleteObjects(keys: string[]): Promise<void> {
  await post<{ deleted: boolean }>('/api/storage/delete', { keys });
}
