import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getAuthorizedUser: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/auth', () => ({ getAuthorizedUser: mocks.getAuthorizedUser }));
vi.mock('@/lib/r2.server', async () => {
  const { S3Client } = await import('@aws-sdk/client-s3');
  const client = new S3Client({
    region: 'auto', endpoint: 'https://example.r2.cloudflarestorage.com',
    credentials: { accessKeyId: 'test-key', secretAccessKey: 'test-secret' },
    requestChecksumCalculation: 'WHEN_REQUIRED',
  });
  return { getR2Client: () => client, getR2Bucket: () => 'test-bucket' };
});

import { POST as upload } from '@/app/api/storage/upload-url/route';
import { POST as download } from '@/app/api/storage/download-url/route';
import { POST as remove } from '@/app/api/storage/delete/route';
import { getR2Client } from '@/lib/r2.server';

function request(body: unknown): Request {
  return new Request('https://app.example/api/storage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

beforeEach(() => {
  mocks.getAuthorizedUser.mockReset();
  mocks.getAuthorizedUser.mockResolvedValue({ status: 200, user: { id: 'user-a' } });
  vi.restoreAllMocks();
});

describe('storage routes', () => {
  it('returns 401 or 403 before processing any unauthenticated request', async () => {
    for (const status of [401, 403]) {
      mocks.getAuthorizedUser.mockResolvedValue({ status });
      for (const handler of [upload, download, remove]) expect((await handler(request({}))).status).toBe(status);
    }
  });

  it('signs the server-generated upload key, MIME type, length and expiry', async () => {
    const response = await upload(request({ kind: 'original', contentType: 'image/jpeg', bytes: 123, key: 'user-b/anything' }));
    expect(response.status).toBe(200);
    const result = await response.json() as { key: string; url: string; expiresIn: number };
    expect(result.key).toMatch(/^user-a\/original\/[0-9a-f-]{36}\.jpg$/);
    expect(result.expiresIn).toBe(300);
    const signed = new URL(result.url);
    expect(signed.searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;content-type;host');
    expect(signed.searchParams.get('X-Amz-Expires')).toBe('300');
    expect(signed.pathname).toContain(result.key);
    expect((await upload(request({ kind: 'original', contentType: 'image/gif', bytes: 1 }))).status).toBe(400);
  });

  it('rejects foreign or unsafe keys before signing or deleting anything', async () => {
    const send = vi.spyOn(getR2Client(), 'send');
    for (const handler of [download, remove]) {
      for (const key of ['user-b/original/a.jpg', 'user-a/../b', '']) {
        expect((await handler(request({ keys: ['user-a/original/a.jpg', key] }))).status).toBe(403);
      }
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('signs GET URLs with optional attachment disposition and one-hour expiry', async () => {
    const response = await download(request({ keys: ['user-a/rendered/a.jpg'], filename: '사진.jpg' }));
    expect(response.status).toBe(200);
    const result = await response.json() as { urls: { key: string; url: string }[]; expiresIn: number };
    expect(result.expiresIn).toBe(3600);
    const signed = new URL(result.urls[0].url);
    expect(signed.searchParams.get('X-Amz-Expires')).toBe('3600');
    expect(signed.searchParams.get('response-content-disposition')).toBe("attachment; filename*=UTF-8''%EC%82%AC%EC%A7%84.jpg");
    expect((await download(request({ keys: ['user-a/a'], filename: 'bad\r\nheader' }))).status).toBe(400);
  });

  it('sends individual deletes and reports a partial R2 failure', async () => {
    const send = vi.spyOn(getR2Client(), 'send')
      .mockResolvedValueOnce({} as never)
      .mockRejectedValueOnce(new Error('R2 error'));
    const response = await remove(request({ keys: ['user-a/a', 'user-a/b'] }));
    expect(response.status).toBe(502);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0].input).toMatchObject({ Bucket: 'test-bucket', Key: 'user-a/a' });
    expect(send.mock.calls[1][0].input).toMatchObject({ Bucket: 'test-bucket', Key: 'user-a/b' });
  });
});
