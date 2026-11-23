import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ write: vi.fn() }));
vi.mock('@/lib/supabase/browser', () => ({ createClient: () => ({
  from: () => ({ update: (payload: unknown) => {
    const filters: Record<string, unknown> = {};
    const query = {
      eq(field: string, value: unknown) { filters[field] = value; return query; },
      is(field: string, value: unknown) { filters[field] = value; return mocks.write(payload, filters); },
    };
    return query;
  } }),
}) }));

const item = (id: string, placeholder: string | null = null) => ({ id, placeholder, thumbnail_key: `thumbnail/${id}` });
const image = { naturalWidth: 600, naturalHeight: 400 } as HTMLImageElement;

beforeEach(() => {
  vi.resetModules();
  mocks.write.mockReset().mockResolvedValue({ error: null });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage: vi.fn() }), toDataURL: () => 'data:image/jpeg;base64,YWJj' }) });
});
afterEach(() => vi.unstubAllGlobals());

describe('placeholder backfill', () => {
  it('writes only missing placeholders once per id, sequentially, and ignores failures', async () => {
    let rejectFirst: (error: Error) => void = () => {};
    mocks.write.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectFirst = reject; }));
    const { backfillAlbumPlaceholder } = await import('@/lib/album-placeholder');
    backfillAlbumPlaceholder(item('a'), image);
    backfillAlbumPlaceholder(item('b'), image);
    backfillAlbumPlaceholder(item('a'), image);
    backfillAlbumPlaceholder(item('present', 'data:image/jpeg;base64,YWJj'), image);
    await vi.waitFor(() => expect(mocks.write).toHaveBeenCalledTimes(1));
    expect(mocks.write).toHaveBeenNthCalledWith(1, { placeholder: 'data:image/jpeg;base64,YWJj' }, { id: 'a', thumbnail_key: 'thumbnail/a', placeholder: null });
    rejectFirst(new Error('offline'));
    await vi.waitFor(() => expect(mocks.write).toHaveBeenCalledTimes(2));
    expect(mocks.write).toHaveBeenNthCalledWith(2, { placeholder: 'data:image/jpeg;base64,YWJj' }, { id: 'b', thumbnail_key: 'thumbnail/b', placeholder: null });
    backfillAlbumPlaceholder(item('a'), image);
    await Promise.resolve();
    expect(mocks.write).toHaveBeenCalledTimes(2);
  });

  it('stops queued writes when the placeholder column is unavailable', async () => {
    mocks.write.mockResolvedValueOnce({ error: { code: '42703', message: 'column photos.placeholder does not exist' } });
    const { backfillAlbumPlaceholder } = await import('@/lib/album-placeholder');
    backfillAlbumPlaceholder(item('a'), image);
    backfillAlbumPlaceholder(item('b'), image);
    await vi.waitFor(() => expect(mocks.write).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    backfillAlbumPlaceholder(item('c'), image);
    await Promise.resolve();
    expect(mocks.write).toHaveBeenCalledTimes(1);
  });

  it('skips a tainted image without writing or trying the same id again', async () => {
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage: vi.fn() }), toDataURL: () => { throw new Error('SecurityError'); } }) });
    const { backfillAlbumPlaceholder } = await import('@/lib/album-placeholder');
    backfillAlbumPlaceholder(item('a'), image);
    backfillAlbumPlaceholder(item('a'), image);
    await Promise.resolve();
    expect(mocks.write).not.toHaveBeenCalled();
  });
});
