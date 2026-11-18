export const UPLOAD_EXPIRES_IN = 5 * 60;
export const DOWNLOAD_EXPIRES_IN = 60 * 60;
export const MAX_ORIGINAL_BYTES = 60 * 1024 * 1024;
export const MAX_OTHER_BYTES = 20 * 1024 * 1024;
export const MAX_KEYS = 100;

export type StorageKind = 'original' | 'rendered' | 'thumbnail' | 'logo';

const extensions = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
} as const;

export function isStorageKind(value: unknown): value is StorageKind {
  return value === 'original' || value === 'rendered' || value === 'thumbnail' || value === 'logo';
}

export function imageExtension(kind: StorageKind, contentType: unknown): string | null {
  if (typeof contentType !== 'string' || !Object.hasOwn(extensions, contentType)) return null;
  if (contentType === 'image/gif' && kind !== 'logo') return null;
  return extensions[contentType as keyof typeof extensions];
}

export function validUploadSize(kind: StorageKind, bytes: unknown): bytes is number {
  // 완성본도 원본 해상도라 큰 스캔이면 20MB를 넘을 수 있어 원본과 같은 상한을 쓴다
  const limit = kind === 'original' || kind === 'rendered' ? MAX_ORIGINAL_BYTES : MAX_OTHER_BYTES;
  return typeof bytes === 'number' && Number.isSafeInteger(bytes) && bytes > 0 && bytes <= limit;
}

export function ownsStorageKey(userId: string, key: unknown): key is string {
  if (typeof key !== 'string' || !userId || !key.startsWith(`${userId}/`)) return false;
  if (key.includes('..') || key.includes('\\') || /[\u0000-\u001f\u007f]/.test(key)) return false;
  const parts = key.slice(userId.length + 1).split('/');
  return parts.every((part) => part.length > 0 && part !== '.');
}

export function validKeyList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.length <= MAX_KEYS && value.every((key: unknown) => typeof key === 'string');
}
