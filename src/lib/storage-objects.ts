import { MAX_KEYS, type StorageKind } from '@/lib/r2-validation';
import { deleteObjects, putToR2, requestDownloadUrls, requestUpload } from '@/lib/storage';

export async function uploadObject(kind: StorageKind, blob: Blob, pendingKeys: string[]): Promise<string> {
  const { key, url } = await requestUpload(kind, blob.type, blob.size);
  // A failed PUT may still have reached R2, so record the key before sending it.
  pendingKeys.push(key);
  await putToR2(url, blob, blob.type);
  return key;
}

export async function deleteObjectBatches(keys: string[]): Promise<void> {
  const uniqueKeys = [...new Set(keys)];
  for (let i = 0; i < uniqueKeys.length; i += MAX_KEYS) await deleteObjects(uniqueKeys.slice(i, i + MAX_KEYS));
}

export async function downloadObjects(keys: string[]): Promise<Map<string, Blob>> {
  const uniqueKeys = [...new Set(keys)];
  const blobs = new Map<string, Blob>();
  for (let i = 0; i < uniqueKeys.length; i += MAX_KEYS) {
    const batch = uniqueKeys.slice(i, i + MAX_KEYS);
    const { urls } = await requestDownloadUrls(batch);
    if (urls.length !== batch.length || new Set(urls.map(({ key }) => key)).size !== batch.length || urls.some(({ key }) => !batch.includes(key))) {
      throw new Error('파일 주소를 확인할 수 없습니다.');
    }
    const results = await Promise.all(urls.map(async ({ key, url }) => {
      const response = await fetch(url, { cache: 'no-store' });
      if (!response.ok) throw new Error('파일을 불러오지 못했습니다.');
      return [key, await response.blob()] as const;
    }));
    for (const [key, blob] of results) blobs.set(key, blob);
  }
  return blobs;
}
