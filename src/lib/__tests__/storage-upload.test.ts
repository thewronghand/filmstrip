import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { abortPendingUploads, enableUploads, putToR2, requestDownloadUrls, requestUpload, UPLOAD_TIMEOUT_MS } from '@/lib/storage';

class FakeRequest {
  static current: FakeRequest;
  upload: { onprogress: ((event: { loaded: number; total: number; lengthComputable: boolean }) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  status = 200;
  timeout = 0;
  open = vi.fn();
  setRequestHeader = vi.fn();
  send = vi.fn();
  abort = vi.fn(() => this.onabort?.());
  constructor() { FakeRequest.current = this; }
}
beforeEach(() => enableUploads());
afterEach(() => { abortPendingUploads(); vi.unstubAllGlobals(); });

it('sends the signed PUT with MIME and reports upload progress', async () => {
  vi.stubGlobal('XMLHttpRequest', FakeRequest);
  const blob = new Blob(['12345678'], { type: 'image/jpeg' });
  const progress = vi.fn();
  const result = putToR2('https://storage.test/signed', blob, blob.type, progress);
  const request = FakeRequest.current;
  expect(request.open).toHaveBeenCalledWith('PUT', 'https://storage.test/signed');
  expect(request.setRequestHeader).toHaveBeenCalledWith('Content-Type', 'image/jpeg');
  expect(request.send).toHaveBeenCalledWith(blob);
  expect(request.timeout).toBe(UPLOAD_TIMEOUT_MS);
  request.upload.onprogress?.({ loaded: 4, total: 8, lengthComputable: true });
  request.onload?.();
  await result;
  expect(progress.mock.calls.map(([value]) => value)).toEqual([0, 50, 100]);
});

it('aborts active uploads on signal or when the editor unmounts', async () => {
  vi.stubGlobal('XMLHttpRequest', FakeRequest);
  const controller = new AbortController();
  const first = putToR2('https://storage.test/signed', new Blob(['x']), 'image/png', undefined, controller.signal);
  const firstRequest = FakeRequest.current;
  controller.abort();
  await expect(first).rejects.toThrow('파일 업로드가 취소되었습니다.');
  expect(firstRequest.abort).toHaveBeenCalledOnce();
  const second = putToR2('https://storage.test/signed', new Blob(['x']), 'image/png');
  const secondRequest = FakeRequest.current;
  abortPendingUploads();
  await expect(second).rejects.toThrow('파일 업로드가 취소되었습니다.');
  expect(secondRequest.abort).toHaveBeenCalledOnce();
  await expect(putToR2('https://storage.test/signed', new Blob(['x']), 'image/png')).rejects.toThrow('파일 업로드가 취소되었습니다.');
});

it('reports timeout and retains HTTP status for authorization errors', async () => {
  vi.stubGlobal('XMLHttpRequest', FakeRequest);
  const upload = putToR2('https://storage.test/signed', new Blob(['x']), 'image/png');
  FakeRequest.current.ontimeout?.();
  await expect(upload).rejects.toThrow('파일 업로드 시간이 초과되었습니다.');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 403 })));
  await expect(requestDownloadUrls(['user/logo/key'])).rejects.toMatchObject({ status: 403 });
});

it('discards an upload URL requested before logout even after uploads are reenabled', async () => {
  let finishRequest: ((response: Response) => void) | undefined;
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { finishRequest = resolve; })));
  const upload = requestUpload('original', 'image/jpeg', 10);
  abortPendingUploads();
  enableUploads();
  finishRequest?.(new Response(JSON.stringify({ key: 'old/key', url: 'https://storage.test/signed', expiresIn: 300 })));
  await expect(upload).rejects.toThrow('파일 업로드가 취소되었습니다.');
});

it('rejects unsuccessful HTTP and network uploads', async () => {
  vi.stubGlobal('XMLHttpRequest', FakeRequest);
  const result = putToR2('https://storage.test/signed', new Blob(['x']), 'image/png');
  FakeRequest.current.status = 403; FakeRequest.current.onload?.();
  await expect(result).rejects.toThrow('파일 업로드에 실패했습니다.');
  const network = putToR2('https://storage.test/signed', new Blob(['x']), 'image/png');
  FakeRequest.current.onerror?.();
  await expect(network).rejects.toThrow('파일 업로드에 실패했습니다.');
});
