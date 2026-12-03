import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// 내 앨범 백필 — placeholder 백필과 같은 규칙(사진당 1회, 순차, 실패 무시, 칸 없음이면 멈춤, tainted면 건너뜀)
const mocks = vi.hoisted(() => ({ write: vi.fn() }));
vi.mock('@/lib/supabase/browser', () => ({ createClient: () => ({
  from: () => ({ update: (payload: unknown) => {
    const filters: Record<string, unknown> = {};
    const query = {
      eq(field: string, value: unknown) { filters[field] = value; return query; },
      is(field: string, value: unknown) { filters[field] = value; return query; },
      select() { return mocks.write(payload, filters); },
    };
    return query;
  } }),
}) }));

const item = (id: string) => ({ id, glow: null, thumbnail_key: `thumbnail/${id}` });
const image = { complete: true, naturalWidth: 600, naturalHeight: 400 } as HTMLImageElement;
// 48×32 단색 픽셀(바탕만, 번짐 없음)
function canvasStub(readable = true) {
  return { width: 0, height: 0, getContext: () => ({
    drawImage: vi.fn(),
    getImageData: (_x: number, _y: number, w: number, h: number) => {
      if (!readable) throw new Error('SecurityError');
      return { data: new Uint8ClampedArray(w * h * 4).fill(128) };
    },
  }) };
}

beforeEach(() => {
  vi.resetModules();
  mocks.write.mockReset().mockImplementation(async (_payload: unknown, filters: Record<string, unknown>) => ({ data: [{ id: filters.id }], error: null }));
  vi.stubGlobal('document', { createElement: () => canvasStub() });
});
// 앞 테스트의 큐가 남긴 유휴 대기(다음 틱)를 비운 뒤 전역을 되돌린다 — 다음 테스트의 document 스텁을 건드리지 않게
afterEach(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); vi.unstubAllGlobals(); });

describe('glow backfill', () => {
  it('writes only missing glows once per id, sequentially, ignores failures and reports saved values', async () => {
    let rejectFirst: (error: Error) => void = () => {};
    mocks.write.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectFirst = reject; }));
    const saved = vi.fn();
    const { backfillAlbumGlow } = await import('@/lib/album-glow');
    backfillAlbumGlow(item('a'), image, saved);
    backfillAlbumGlow(item('b'), image, saved);
    backfillAlbumGlow(item('a'), image, saved);
    backfillAlbumGlow({ ...item('present'), glow: { v: 1, base: '#808080', blobs: [] } }, image, saved);
    await vi.waitFor(() => expect(mocks.write).toHaveBeenCalledTimes(1));
    const [payload, filters] = mocks.write.mock.calls[0];
    expect(payload).toEqual({ glow: { v: 1, base: expect.stringMatching(/^#[0-9a-f]{6}$/), blobs: [] } });
    expect(filters).toEqual({ id: 'a', thumbnail_key: 'thumbnail/a', glow: null });
    rejectFirst(new Error('offline'));
    await vi.waitFor(() => expect(mocks.write).toHaveBeenCalledTimes(2));
    expect(mocks.write.mock.calls[1][1]).toEqual({ id: 'b', thumbnail_key: 'thumbnail/b', glow: null });
    await vi.waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(saved).toHaveBeenCalledWith('b', payload.glow);
    backfillAlbumGlow(item('a'), image, saved);
    await Promise.resolve();
    expect(mocks.write).toHaveBeenCalledTimes(2);
  });

  it('does not report a write that matched no row (changed or already filled)', async () => {
    mocks.write.mockResolvedValueOnce({ data: [], error: null });
    const saved = vi.fn();
    const { backfillAlbumGlow } = await import('@/lib/album-glow');
    backfillAlbumGlow(item('a'), image, saved);
    await vi.waitFor(() => expect(mocks.write).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(saved).not.toHaveBeenCalled();
  });

  it('stops queued writes when the glow column is unavailable', async () => {
    mocks.write.mockResolvedValueOnce({ data: null, error: { code: '42703', message: 'column photos.glow does not exist' } });
    const { backfillAlbumGlow, glowColumnAvailable } = await import('@/lib/album-glow');
    backfillAlbumGlow(item('a'), image);
    backfillAlbumGlow(item('b'), image);
    await vi.waitFor(() => expect(mocks.write).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(glowColumnAvailable()).toBe(false);
    backfillAlbumGlow(item('c'), image);
    await Promise.resolve();
    expect(mocks.write).toHaveBeenCalledTimes(1);
  });

  it('skips a tainted image without writing or trying the same id again', async () => {
    vi.stubGlobal('document', { createElement: () => canvasStub(false) });
    const { backfillAlbumGlow } = await import('@/lib/album-glow');
    backfillAlbumGlow(item('a'), image);
    backfillAlbumGlow(item('a'), image);
    await Promise.resolve();
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it('recognises only missing-glow column errors', async () => {
    const { isMissingGlowColumn } = await import('@/lib/album-glow');
    expect(isMissingGlowColumn({ code: '42703', message: 'column photos.glow does not exist' })).toBe(true);
    expect(isMissingGlowColumn({ code: 'PGRST204', message: "Could not find the 'glow' column of 'photos' in the schema cache" })).toBe(true);
    expect(isMissingGlowColumn({ code: '42703', message: 'column photos.placeholder does not exist' })).toBe(false);
    expect(isMissingGlowColumn({ code: 'XX000', message: 'glow' })).toBe(false);
    expect(isMissingGlowColumn(null)).toBe(false);
  });

  it('computes only when the browser is idle and skips an image that went empty meanwhile', async () => {
    const idle: (() => void)[] = [];
    vi.stubGlobal('requestIdleCallback', (run: () => void) => idle.push(run));
    vi.stubGlobal('cancelIdleCallback', () => {});
    const createElement = vi.fn(() => canvasStub());
    vi.stubGlobal('document', { createElement });
    const { backfillAlbumGlow } = await import('@/lib/album-glow');
    const emptied = { complete: true, naturalWidth: 600, naturalHeight: 400 };
    backfillAlbumGlow(item('a'), emptied as HTMLImageElement);
    await vi.waitFor(() => expect(idle).toHaveLength(1));
    expect(createElement).not.toHaveBeenCalled();
    emptied.naturalWidth = 0;
    idle[0]();
    backfillAlbumGlow(item('b'), image);
    await vi.waitFor(() => expect(idle).toHaveLength(2));
    expect(createElement).not.toHaveBeenCalled();
    expect(mocks.write).not.toHaveBeenCalled();
    idle[1]();
    await vi.waitFor(() => expect(mocks.write).toHaveBeenCalledTimes(1));
    expect(mocks.write.mock.calls[0][1]).toMatchObject({ id: 'b' });
  });
});
