import { afterEach, describe, expect, it, vi } from 'vitest';
import { deriveSlots } from '@/lib/slots';

const mocks = vi.hoisted(() => ({ drawFrame: vi.fn(), loadFrameFonts: vi.fn(), loadImage: vi.fn() }));
vi.mock('@/lib/frame', () => ({ drawFrame: mocks.drawFrame }));
vi.mock('@/lib/font', () => ({ loadFrameFonts: mocks.loadFrameFonts }));
vi.mock('@/lib/download', () => ({ loadImage: mocks.loadImage }));
import { prepareAlbumPhoto, renderAlbumImages, thumbnailDimensions } from '@/lib/album';

afterEach(() => vi.unstubAllGlobals());

describe('album image rendering', () => {
  it('keeps aspect ratio and never enlarges a small image', () => {
    expect(thumbnailDimensions(6000, 4420)).toEqual({ width: 1200, height: 884 });
    expect(thumbnailDimensions(2000, 4000)).toEqual({ width: 600, height: 1200 });
    expect(thumbnailDimensions(300, 200)).toEqual({ width: 300, height: 200 });
  });

  it('renders the full frame and its thumbnail as JPEG with the requested quality', async () => {
    const encodes: { width: number; height: number; type: string; quality: number }[] = [];
    const contexts = [{ drawImage: vi.fn() }, { drawImage: vi.fn() }];
    let canvasIndex = 0;
    vi.stubGlobal('document', { createElement: () => {
      const context = contexts[canvasIndex++];
      return {
        width: 0, height: 0,
        getContext: () => context,
        toBlob(this: { width: number; height: number }, callback: (blob: Blob) => void, type: string, quality: number) {
          encodes.push({ width: this.width, height: this.height, type, quality });
          callback(new Blob(['jpeg'], { type }));
        },
        toDataURL: () => 'data:image/jpeg;base64,YWJj',
      };
    } });
    const image = { naturalWidth: 6000, naturalHeight: 4000 } as HTMLImageElement;
    const slots = deriveSlots({ date: '', iso: '', aperture: '', shutter: '', photographer: '' });
    const output = await renderAlbumImages(image, slots, new Map());
    expect(mocks.drawFrame).toHaveBeenCalledWith(contexts[0], image, slots, new Map(), 1, true, { rotate: 0, flipX: false });
    expect(mocks.drawFrame).toHaveBeenCalledOnce();
    expect(encodes).toEqual([
      { width: 6000, height: 4420, type: 'image/jpeg', quality: 0.92 },
      { width: 1200, height: 884, type: 'image/jpeg', quality: 0.85 },
    ]);
    expect(contexts[1].drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1200, 884);
    expect(contexts[1].drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 24, 18);
    expect(output).toMatchObject({ renderedWidth: 6000, renderedHeight: 4420, thumbnailWidth: 1200, thumbnailHeight: 884, placeholder: 'data:image/jpeg;base64,YWJj' });
  });

  it('sizes the rendered frame and thumbnail by the rotated photo', async () => {
    const encodes: { width: number; height: number }[] = [];
    vi.stubGlobal('document', { createElement: () => ({
      width: 0, height: 0,
      getContext: () => ({ drawImage: vi.fn() }),
      toBlob(this: { width: number; height: number }, callback: (blob: Blob) => void, type: string) { encodes.push({ width: this.width, height: this.height }); callback(new Blob(['jpeg'], { type })); },
      toDataURL: () => 'data:image/jpeg;base64,YWJj',
    }) });
    mocks.drawFrame.mockClear();
    const image = { naturalWidth: 6000, naturalHeight: 4000 } as HTMLImageElement;
    const slots = deriveSlots({ date: '', iso: '', aperture: '', shutter: '', photographer: '' });
    const transform = { rotate: 90, flipX: true } as const;
    const output = await renderAlbumImages(image, slots, new Map(), transform);
    expect(mocks.drawFrame).toHaveBeenCalledWith(expect.anything(), image, slots, new Map(), 1, true, transform);
    expect(encodes[0]).toEqual({ width: 4000, height: 6420 });
    expect(output).toMatchObject({ renderedWidth: 4000, renderedHeight: 6420 });
  });

  it('prepares an album photo with the transform carried in its inputs', async () => {
    vi.stubGlobal('document', { createElement: () => ({
      width: 0, height: 0,
      getContext: () => ({ drawImage: vi.fn() }),
      toBlob: (callback: (blob: Blob) => void, type: string) => callback(new Blob(['jpeg'], { type })),
      toDataURL: () => 'data:image/jpeg;base64,YWJj',
    }) });
    mocks.drawFrame.mockClear();
    mocks.loadImage.mockResolvedValue({ naturalWidth: 6000, naturalHeight: 4000, removeAttribute: vi.fn() });
    const slots = deriveSlots({ date: '', iso: '', aperture: '', shutter: '', photographer: '' });
    const transform = { rotate: 180, flipX: false } as const;
    const inputs = { date: '', cameraId: 'none', filmId: 'none', iso: '', aperture: '', shutter: '', photographer: '', overrides: { transform } };
    const prepared = await prepareAlbumPhoto({ original: new Blob(['o']) }, inputs, slots, new Map());
    expect(mocks.drawFrame).toHaveBeenCalledWith(expect.anything(), expect.anything(), slots, new Map(), 1, true, transform);
    // 원본 크기는 변환과 무관하게 그대로 기록한다
    expect(prepared).toMatchObject({ width: 6000, height: 4000 });
  });
});
