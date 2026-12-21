import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc: mocks.rpc }) }));
vi.mock('@/lib/r2.server', async () => {
  const { S3Client } = await import('@aws-sdk/client-s3');
  const client = new S3Client({
    region: 'auto', endpoint: 'https://example.r2.cloudflarestorage.com',
    credentials: { accessKeyId: 'test-key', secretAccessKey: 'test-secret' },
    requestChecksumCalculation: 'WHEN_REQUIRED',
  });
  return { getR2Client: () => client, getR2Bucket: () => 'test-bucket' };
});

import { GET as album } from '@/app/api/public/album/route';
import { POST as imageUrls } from '@/app/api/public/image-urls/route';

const user = '11111111-1111-4111-8111-111111111111';
const publicId = '00000000-0000-4000-8000-000000000001';
const privateId = '00000000-0000-4000-8000-000000000002';
const missingId = '00000000-0000-4000-8000-000000000003';
const thumbnailKey = `${user}/thumbnail/22222222-2222-4222-8222-222222222222.jpg`;

function post(body: unknown): Request {
  return new Request('https://app.example/api/public/image-urls', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

beforeEach(() => { mocks.rpc.mockReset(); });

describe('public album route', () => {
  it('returns the display-only page and no-store headers', async () => {
    const glow = { v: 1, base: '#aabbcc', blobs: [{ c: '#112233', x: 0.5, y: 0.5, rx: 0.5, ry: 0.42, a: 0 }] };
    const item = { id: publicId, updated_at: '2026-11-24T00:00:00Z', taken_on: null, thumbnail_width: 10, thumbnail_height: 10, rendered_width: 20, rendered_height: 20, placeholder: null, glow };
    // glow 안의 알 수 없는 키도 응답에 실리지 않는다(검사한 값만)
    mocks.rpc.mockResolvedValue({ data: [{ ...item, thumbnail_key: 'leak', glow: { ...glow, extra: 'leak' } }], error: null });
    const response = await album(new Request('https://app.example/api/public/album?slug=home&offset=30'));
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await response.json()).toEqual({ items: [item] });
    expect(mocks.rpc).toHaveBeenCalledWith('public_album_page', { p_slug: 'home', p_offset: 30, p_limit: 30 });
  });

  it('rejects a missing or malformed slug before querying', async () => {
    for (const query of ['', '?offset=0', '?slug=', '?slug=a', '?slug=A_B', '?slug=a.b', '?slug=..%2Fx', `?slug=${'a'.repeat(31)}`]) {
      expect((await album(new Request(`https://app.example/api/public/album${query}`))).status).toBe(400);
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('answers an unknown slug the same as an album with no public photos', async () => {
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    const unknown = await album(new Request('https://app.example/api/public/album?slug=nobody_here'));
    const empty = await album(new Request('https://app.example/api/public/album?slug=home'));
    expect(unknown.status).toBe(empty.status);
    expect(await unknown.text()).toBe(await empty.text());
    expect(mocks.rpc).toHaveBeenCalledWith('public_album_page', { p_slug: 'nobody_here', p_offset: 0, p_limit: 30 });
  });

  it('rejects a bad offset and treats a missing function as an empty album', async () => {
    expect((await album(new Request('https://app.example/api/public/album?slug=home&offset=-1'))).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
    expect(await (await album(new Request('https://app.example/api/public/album?slug=home'))).json()).toEqual({ items: [] });
  });
});

describe('public image url route', () => {
  it('rejects original, logo, malformed and oversized requests before querying', async () => {
    for (const body of [{ slug: 'home', ids: [publicId], kind: 'original' }, { slug: 'home', ids: [publicId], kind: 'logo' }, { slug: 'home', ids: ['photo'], kind: 'thumbnail' }, { slug: 'home', ids: [], kind: 'thumbnail' }, { slug: 'home', ids: Array.from({ length: 101 }, () => publicId), kind: 'thumbnail' }]) {
      expect((await imageUrls(post(body))).status).toBe(400);
    }
    expect((await imageUrls(post({ ids: [publicId], kind: 'thumbnail' }))).status).toBe(400);
    expect((await imageUrls(post({ slug: 'Bad.Slug', ids: [publicId], kind: 'thumbnail' }))).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('signs only returned public keys and never puts keys in the response', async () => {
    mocks.rpc.mockResolvedValue({ data: [{ id: publicId, object_key: thumbnailKey }], error: null });
    const response = await imageUrls(post({ slug: 'home', ids: [publicId, privateId, missingId], kind: 'thumbnail' }));
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    const text = await response.text();
    expect(text).not.toContain('object_key');
    expect(text).not.toContain('"key"');
    const result = JSON.parse(text) as { urls: { id: string; url: string }[] };
    expect(result.urls.map((entry) => Object.keys(entry).sort())).toEqual([['id', 'url']]);
    expect(result.urls[0].id).toBe(publicId);
    expect(new URL(result.urls[0].url).searchParams.get('X-Amz-Expires')).toBe('3600');
    expect(mocks.rpc).toHaveBeenCalledWith('public_photo_keys', { p_slug: 'home', p_ids: [publicId, privateId, missingId], p_kind: 'thumbnail' });
  });

  it('answers private and nonexistent ids identically', async () => {
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    const privateResponse = await imageUrls(post({ slug: 'home', ids: [privateId], kind: 'rendered' }));
    const missingResponse = await imageUrls(post({ slug: 'home', ids: [missingId], kind: 'rendered' }));
    expect(privateResponse.status).toBe(missingResponse.status);
    expect(await privateResponse.text()).toBe(await missingResponse.text());
  });

  it('does not sign an original-path key even if the database returns one', async () => {
    mocks.rpc.mockResolvedValue({ data: [{ id: publicId, object_key: `${user}/original/22222222-2222-4222-8222-222222222222.jpg` }, { id: privateId, object_key: thumbnailKey }], error: null });
    const result = await (await imageUrls(post({ slug: 'home', ids: [publicId], kind: 'thumbnail' }))).json() as { urls: unknown[] };
    expect(result.urls).toEqual([]);
  });

  it('returns no urls when the database function is missing', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: '42883', message: 'function does not exist' } });
    expect(await (await imageUrls(post({ slug: 'home', ids: [publicId], kind: 'thumbnail' }))).json()).toEqual({ urls: [] });
  });
});
