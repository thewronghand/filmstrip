import { MAX_KEYS, type StorageKind } from '@/lib/r2-validation';
import { deleteObjects, putToR2, requestDownloadUrls, requestUpload } from '@/lib/storage';

export async function uploadObject(kind: StorageKind, blob: Blob, pendingKeys: string[], onProgress?: (percent: number) => void): Promise<string> {
  const { key, url } = await requestUpload(kind, blob.type, blob.size);
  // PUT 실패 후에도 객체가 남을 수 있으므로 요청 전에 키를 기록한다.
  pendingKeys.push(key);
  await putToR2(url, blob, blob.type, onProgress);
  return key;
}

// 한 로고의 URL이나 이미지가 실패해도 나머지 로고는 반환한다.
export async function downloadObjectsPartial(keys: string[]): Promise<Map<string, Blob>> {
  const uniqueKeys = [...new Set(keys)];
  const blobs = new Map<string, Blob>();
  for (let i = 0; i < uniqueKeys.length; i += MAX_KEYS) {
    const batch = uniqueKeys.slice(i, i + MAX_KEYS);
    let urls: { key: string; url: string }[];
    try { ({ urls } = await requestDownloadUrls(batch)); }
    catch (error) {
      if (error && typeof error === 'object' && 'status' in error && (error.status === 401 || error.status === 403)) throw error;
      const results = await Promise.allSettled(batch.map(async (key) => (await requestDownloadUrls([key])).urls[0]));
      urls = results.flatMap((result) => result.status === 'fulfilled' && result.value ? [result.value] : []);
    }
    await Promise.all(urls.filter(({ key }) => batch.includes(key)).map(async ({ key, url }) => {
      try {
        const response = await fetch(url, { cache: 'no-store' });
        if (response.ok) blobs.set(key, await response.blob());
      } catch { /* 로고 하나의 실패가 프리셋 목록 전체를 가리지 않게 한다. */ }
    }));
  }
  return blobs;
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
