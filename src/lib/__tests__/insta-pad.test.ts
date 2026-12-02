import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALBUM_JPEG_QUALITY } from '@/lib/album';
import { bulkDownloadNames } from '@/lib/album-list';
import { bulkExportActions } from '@/lib/export-platform';
import { collectInstaFiles, DEFAULT_INSTA_SETTINGS, CHROME_PIXEL_LIMIT, instaActionLabel, instaFailureNotice, instaFilename, createRenderLock, instaPadLayout, instaPixelLimit, instaZipFilename, IOS_PIXEL_LIMIT, jpegSize, readInstaSettings, renderInstaPad, writeInstaSettings } from '@/lib/insta-pad';

afterEach(() => vi.unstubAllGlobals());

const NO_LIMIT = { maxPixels: Number.POSITIVE_INFINITY, maxSide: Number.POSITIVE_INFINITY };

describe('instaPadLayout', () => {
  it('grows only the short axis and centers the photo', () => {
    // 가로 사진 → 1:1이면 위아래 여백
    expect(instaPadLayout(6000, 4400, '1:1', NO_LIMIT)).toEqual({ canvasWidth: 6000, canvasHeight: 6000, x: 0, y: 800, drawWidth: 6000, drawHeight: 4400, scaled: false });
    // 세로 사진 → 1:1이면 좌우 여백
    expect(instaPadLayout(3000, 4000, '1:1', NO_LIMIT)).toMatchObject({ canvasWidth: 4000, canvasHeight: 4000, x: 500, y: 0 });
    // 세로 사진 → 4:5·3:4
    expect(instaPadLayout(3000, 4500, '4:5', NO_LIMIT)).toMatchObject({ canvasWidth: 3600, canvasHeight: 4500, x: 300, y: 0 });
    expect(instaPadLayout(3000, 4400, '3:4', NO_LIMIT)).toMatchObject({ canvasWidth: 3300, canvasHeight: 4400, x: 150 });
    // 가로 사진 → 4:5면 위아래
    expect(instaPadLayout(4000, 3000, '4:5', NO_LIMIT)).toMatchObject({ canvasWidth: 4000, canvasHeight: 5000, y: 1000 });
  });
  it('uses side padding when a landscape photo is narrower than 1.91:1, and top/bottom when wider', () => {
    expect(instaPadLayout(6000, 4000, '1.91:1', NO_LIMIT)).toMatchObject({ canvasWidth: 7640, canvasHeight: 4000, x: 820, y: 0 });
    expect(instaPadLayout(6000, 2000, '1.91:1', NO_LIMIT)).toMatchObject({ canvasWidth: 6000, canvasHeight: 3141, x: 0, y: 570 });
  });
  it('keeps a photo that already matches the ratio (within 1px)', () => {
    expect(instaPadLayout(5000, 5000, '1:1', NO_LIMIT)).toMatchObject({ canvasWidth: 5000, canvasHeight: 5000, x: 0, y: 0, scaled: false });
    expect(instaPadLayout(5000, 5001, '1:1', NO_LIMIT)).toMatchObject({ canvasWidth: 5000, canvasHeight: 5001 });
    expect(instaPadLayout(4000, 5000, '4:5', NO_LIMIT)).toMatchObject({ canvasWidth: 4000, canvasHeight: 5000 });
    expect(instaPadLayout(1911, 1000, '1.91:1', NO_LIMIT)).toMatchObject({ canvasWidth: 1911, canvasHeight: 1000 });
  });
  it('scales down on iOS only when the canvas exceeds 16,777,216px', () => {
    expect(instaPadLayout(3000, 2000, '1:1', IOS_PIXEL_LIMIT)).toMatchObject({ canvasWidth: 3000, canvasHeight: 3000, scaled: false });
    // 한도와 정확히 같으면 그대로
    expect(instaPadLayout(4096, 3000, '1:1', IOS_PIXEL_LIMIT)).toMatchObject({ canvasWidth: 4096, canvasHeight: 4096, scaled: false });
    const big = instaPadLayout(6000, 4400, '1:1', IOS_PIXEL_LIMIT);
    expect(big).toEqual({ canvasWidth: 4096, canvasHeight: 4096, x: 0, y: 546, drawWidth: 4096, drawHeight: 3004, scaled: true });
    const wide = instaPadLayout(8000, 3000, '1.91:1', IOS_PIXEL_LIMIT);
    expect(wide.scaled).toBe(true);
    expect(wide.canvasWidth * wide.canvasHeight).toBeLessThanOrEqual(IOS_PIXEL_LIMIT.maxPixels);
    expect(Math.abs(wide.canvasWidth / wide.canvasHeight - 1.91)).toBeLessThan(0.002);
  });
  it('keeps full resolution on desktop and Android within the Chrome canvas limit', () => {
    expect(instaPadLayout(6000, 4400, '1:1', CHROME_PIXEL_LIMIT)).toEqual({ canvasWidth: 6000, canvasHeight: 6000, x: 0, y: 800, drawWidth: 6000, drawHeight: 4400, scaled: false });
    expect(instaPadLayout(6000, 4400, '1:1', instaPixelLimit('desktop'))).toMatchObject({ canvasWidth: 6000, scaled: false });
    expect(instaPadLayout(6000, 4400, '1:1', instaPixelLimit('android'))).toMatchObject({ canvasWidth: 6000, scaled: false });
    expect(instaPadLayout(6000, 4400, '1:1', instaPixelLimit('ios'))).toMatchObject({ canvasWidth: 4096, scaled: true });
    // 한 변 한도: 같으면 그대로, 넘으면 비율 유지 축소(인스타 비율에선 면적이 먼저 걸려 작은 한도로 확인)
    const sideLimit = { maxPixels: Number.POSITIVE_INFINITY, maxSide: 1000 };
    expect(instaPadLayout(1000, 800, '1:1', sideLimit)).toMatchObject({ canvasWidth: 1000, canvasHeight: 1000, scaled: false });
    expect(instaPadLayout(2000, 1600, '1:1', sideLimit)).toEqual({ canvasWidth: 1000, canvasHeight: 1000, x: 0, y: 100, drawWidth: 1000, drawHeight: 800, scaled: true });
    // 면적 한도(268,435,456px = 16384²)
    const area = instaPadLayout(20000, 15000, '1:1', CHROME_PIXEL_LIMIT);
    expect(area).toMatchObject({ canvasWidth: 16384, canvasHeight: 16384, scaled: true });
  });
});

describe('instaFilename', () => {
  it('adds the ratio suffix before the extension', () => {
    expect(instaFilename('scan-filmstrip.jpg', '1:1')).toBe('scan-filmstrip_ig_1x1.jpg');
    expect(instaFilename('scan-filmstrip.jpg', '4:5')).toBe('scan-filmstrip_ig_4x5.jpg');
    expect(instaFilename('scan-filmstrip.jpg', '3:4')).toBe('scan-filmstrip_ig_3x4.jpg');
    expect(instaFilename('scan-filmstrip.jpg', '1.91:1')).toBe('scan-filmstrip_ig_191x100.jpg');
    expect(instaFilename('noext', '1:1')).toBe('noext_ig_1x1');
  });
  it('keeps names unique for a multi-photo export', () => {
    const names = bulkDownloadNames([{ id: 'a', original_filename: 'same.jpg' }, { id: 'b', original_filename: 'same.jpg' }]).map((name) => instaFilename(name, '4:5'));
    expect(names).toEqual(['same-filmstrip_ig_4x5.jpg', 'same-filmstrip-2_ig_4x5.jpg']);
  });
});

describe('renderInstaPad', () => {
  it('fills the pad color, draws the photo centered and encodes with the album JPEG quality', async () => {
    const bitmap = { width: 600, height: 400, close: vi.fn() };
    vi.stubGlobal('createImageBitmap', vi.fn(async () => bitmap));
    const context = { fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn(), imageSmoothingQuality: 'low' };
    const canvas = {
      width: 0, height: 0, getContext: () => context,
      toBlob(this: { width: number; height: number }, callback: (blob: Blob) => void, type: string, quality: number) {
        encodes.push({ width: this.width, height: this.height, type, quality });
        callback(new Blob(['jpeg'], { type }));
      },
    };
    const encodes: { width: number; height: number; type: string; quality: number }[] = [];
    vi.stubGlobal('document', { createElement: () => canvas });
    const result = await renderInstaPad(new Blob(['src']), { ratio: '1:1', color: 'black' }, { limit: CHROME_PIXEL_LIMIT });
    expect(result).toMatchObject({ width: 600, height: 600, scaled: false });
    expect(context.fillStyle).toBe('#000000');
    expect(context.fillRect).toHaveBeenCalledWith(0, 0, 600, 600);
    expect(context.drawImage).toHaveBeenCalledWith(bitmap, 0, 100, 600, 400);
    expect(encodes).toEqual([{ width: 600, height: 600, type: 'image/jpeg', quality: ALBUM_JPEG_QUALITY }]);
    // 비트맵·캔버스 정리
    expect(bitmap.close).toHaveBeenCalled();
    expect(canvas.width).toBe(1);
  });
});

/** SOF0까지만 있는 최소 JPEG 헤더 */
function jpegHeader(width: number, height: number): Uint8Array<ArrayBuffer> {
  const app0 = [0xff, 0xe0, 0x00, 0x10, ...Array.from({ length: 14 }, () => 0)];
  const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03, ...Array.from({ length: 9 }, () => 0)];
  return new Uint8Array([0xff, 0xd8, ...app0, ...sof, 0xff, 0xd9]);
}
function fakeCanvas() {
  const context = { fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn(), imageSmoothingQuality: 'low' };
  const encodes: { width: number; height: number }[] = [];
  const canvas = {
    width: 0, height: 0, getContext: () => context,
    toBlob(this: { width: number; height: number }, callback: (blob: Blob) => void, type: string) {
      encodes.push({ width: this.width, height: this.height });
      callback(new Blob(['jpeg'], { type }));
    },
  };
  vi.stubGlobal('document', { createElement: () => canvas });
  return { context, canvas, encodes };
}

describe('preview rendering', () => {
  it('reads JPEG size from the header without decoding', () => {
    expect(jpegSize(jpegHeader(6000, 4400))).toEqual({ width: 6000, height: 4400 });
    expect(jpegSize(new Uint8Array([1, 2, 3]))).toBeNull();
  });
  it('decodes small and draws the same layout scaled to the preview size, reporting the export size', async () => {
    const decode = vi.fn(async (_source: Blob, options?: ImageBitmapOptions) => ({ width: options?.resizeWidth ?? 6000, height: options?.resizeHeight ?? 4400, close: vi.fn() }));
    vi.stubGlobal('createImageBitmap', decode);
    const { context, encodes } = fakeCanvas();
    const result = await renderInstaPad(new Blob([jpegHeader(6000, 4400)]), { ratio: '1:1', color: 'white' }, { limit: CHROME_PIXEL_LIMIT, outputMaxSide: 1600 });
    // 결과 크기는 실제 내보낼 원본 기준
    expect(result).toMatchObject({ width: 6000, height: 6000, scaled: false });
    expect(decode).toHaveBeenCalledWith(expect.any(Blob), { resizeWidth: 1600, resizeHeight: 1173, resizeQuality: 'high' });
    expect(encodes).toEqual([{ width: 1600, height: 1600 }]);
    expect(context.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 213, 1600, 1173);
  });
  it('falls back to a full decode when resize decoding is not supported', async () => {
    const decode = vi.fn(async (_source: Blob, options?: ImageBitmapOptions) => {
      if (options) throw new Error('unsupported');
      return { width: 6000, height: 4400, close: vi.fn() };
    });
    vi.stubGlobal('createImageBitmap', decode);
    const { encodes } = fakeCanvas();
    const result = await renderInstaPad(new Blob([jpegHeader(6000, 4400)]), { ratio: '1:1', color: 'white' }, { limit: CHROME_PIXEL_LIMIT, outputMaxSide: 1600 });
    expect(decode).toHaveBeenCalledTimes(2);
    expect(result.width).toBe(6000);
    expect(encodes).toEqual([{ width: 1600, height: 1600 }]);
  });
  it('renders exports at full resolution', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 6000, height: 4400, close: vi.fn() })));
    const { encodes } = fakeCanvas();
    await renderInstaPad(new Blob([jpegHeader(6000, 4400)]), { ratio: '1:1', color: 'white' }, { limit: CHROME_PIXEL_LIMIT });
    expect(encodes).toEqual([{ width: 6000, height: 6000 }]);
  });
  it('stops before decoding and before encoding when aborted', async () => {
    const decode = vi.fn(async () => ({ width: 600, height: 400, close: vi.fn() }));
    vi.stubGlobal('createImageBitmap', decode);
    const { encodes, context } = fakeCanvas();
    const before = new AbortController(); before.abort();
    await expect(renderInstaPad(new Blob(['x']), DEFAULT_INSTA_SETTINGS, { limit: CHROME_PIXEL_LIMIT, signal: before.signal })).rejects.toThrow();
    expect(decode).not.toHaveBeenCalled();
    const during = new AbortController();
    context.drawImage.mockImplementation(() => during.abort());
    await expect(renderInstaPad(new Blob(['x']), DEFAULT_INSTA_SETTINGS, { limit: CHROME_PIXEL_LIMIT, signal: during.signal })).rejects.toThrow();
    expect(encodes).toEqual([]);
  });
  it('runs renders one at a time in order', async () => {
    const lock = createRenderLock();
    const log: string[] = [];
    let release: () => void = () => {};
    const first = lock(() => new Promise<void>((resolve) => { log.push('start 1'); release = () => { log.push('end 1'); resolve(); }; }));
    const second = lock(async () => { log.push('start 2'); });
    await Promise.resolve(); await Promise.resolve();
    expect(log).toEqual(['start 1']);
    release();
    await Promise.all([first, second]);
    expect(log).toEqual(['start 1', 'end 1', 'start 2']);
    // 앞 작업이 실패해도 다음 작업은 돈다
    await expect(lock(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    await expect(lock(async () => 'ok')).resolves.toBe('ok');
  });
  it('names the insta ZIP apart from the album bulk ZIP', () => {
    expect(instaZipFilename(new Date(2026, 11, 2, 9, 5))).toBe('filmstrip-ig-20261202-0905.zip');
  });
});

describe('insta export helpers', () => {
  it('labels buttons per platform with the existing bulk export split', () => {
    const labels = (platform: 'desktop' | 'android' | 'ios', fileShare: boolean) => bulkExportActions(platform, fileShare).map((action) => instaActionLabel(platform, action));
    expect(labels('desktop', true)).toEqual(['내보내기']);
    expect(labels('android', true)).toEqual(['저장', '공유']);
    expect(labels('android', false)).toEqual(['저장']);
    expect(labels('ios', true)).toEqual(['공유']);
    expect(labels('ios', false)).toEqual(['저장']);
    expect(instaActionLabel('ios', 'share', 3)).toBe('다음 3장 공유');
  });
  it('skips photos that fail to render and reports them', async () => {
    const progress: number[] = [];
    const result = await collectInstaFiles([{ id: 'a', name: 'a_ig_1x1.jpg' }, { id: 'b', name: 'b_ig_1x1.jpg' }, { id: 'c', name: 'c_ig_1x1.jpg' }], async (entry) => {
      if (entry.id === 'b') throw new Error('boom');
      return new Blob([entry.id]);
    }, undefined, (done) => progress.push(done));
    expect(result.ids).toEqual(['a', 'c']);
    expect(result.files.map((file) => [file.name, file.type])).toEqual([['a_ig_1x1.jpg', 'image/jpeg'], ['c_ig_1x1.jpg', 'image/jpeg']]);
    expect(result.failed).toBe(1);
    expect(progress).toEqual([1, 2, 3]);
    expect(instaFailureNotice(1)).toBe('1장은 만들지 못해 뺐습니다.');
    expect(instaFailureNotice(0)).toBeNull();
  });
  it('rethrows when cancelled instead of counting a failure', async () => {
    const controller = new AbortController();
    await expect(collectInstaFiles([{ id: 'a', name: 'a.jpg' }], async () => { controller.abort(); throw new DOMException('취소', 'AbortError'); }, controller.signal)).rejects.toThrow();
  });
  it('remembers ratio and color, falling back to defaults', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', { localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } } });
    expect(readInstaSettings()).toEqual(DEFAULT_INSTA_SETTINGS);
    writeInstaSettings({ ratio: '1.91:1', color: 'black' });
    expect(readInstaSettings()).toEqual({ ratio: '1.91:1', color: 'black' });
    store.set('filmstrip.instaPad', JSON.stringify({ ratio: '2:1', color: 'black' }));
    expect(readInstaSettings()).toEqual(DEFAULT_INSTA_SETTINGS);
    vi.stubGlobal('window', { localStorage: { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } } });
    expect(readInstaSettings()).toEqual(DEFAULT_INSTA_SETTINGS);
    expect(() => writeInstaSettings(DEFAULT_INSTA_SETTINGS)).not.toThrow();
  });
});
