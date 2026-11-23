import { afterEach, describe, expect, it, vi } from 'vitest';
import { deriveSlots } from '@/lib/slots';

const mocks = vi.hoisted(() => ({ drawFrame: vi.fn(), loadFrameFonts: vi.fn() }));
vi.mock('@/lib/frame', () => ({ drawFrame: mocks.drawFrame }));
vi.mock('@/lib/font', () => ({ loadFrameFonts: mocks.loadFrameFonts }));
import { renderAlbumImages, thumbnailDimensions } from '@/lib/album';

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
    const output = await renderAlbumImages(image, slots, null);
    expect(mocks.drawFrame).toHaveBeenCalledWith(contexts[0], image, slots, null, 1, true);
    expect(mocks.drawFrame).toHaveBeenCalledOnce();
    expect(encodes).toEqual([
      { width: 6000, height: 4420, type: 'image/jpeg', quality: 0.92 },
      { width: 1200, height: 884, type: 'image/jpeg', quality: 0.85 },
    ]);
    expect(contexts[1].drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1200, 884);
    expect(contexts[1].drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 24, 18);
    expect(output).toMatchObject({ renderedWidth: 6000, renderedHeight: 4420, thumbnailWidth: 1200, thumbnailHeight: 884, placeholder: 'data:image/jpeg;base64,YWJj' });
  });
});
