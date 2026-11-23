import { createCanvas, loadImage } from '@napi-rs/canvas';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAlbumPlaceholder } from '@/lib/album-placeholder';

afterEach(() => vi.unstubAllGlobals());

describe('album placeholders', () => {
  it.each([[600, 400], [300, 900], [8, 6]])('encodes a real %i × %i image as a small JPEG', async (width, height) => {
    const source = createCanvas(width, height);
    const context = source.getContext('2d');
    context.fillStyle = '#d7763a'; context.fillRect(0, 0, width, height);
    context.fillStyle = '#4080a0'; context.fillRect(0, 0, width / 2, height / 2);
    const output = createAlbumPlaceholder(source as unknown as CanvasImageSource, width, height, createCanvas(1, 1) as unknown as HTMLCanvasElement);
    expect(output).toMatch(/^data:image\/jpeg;base64,/);
    expect(output!.length).toBeLessThanOrEqual(2048);
    const image = await loadImage(output!);
    expect(Math.max(image.width, image.height)).toBeLessThanOrEqual(24);
    expect(image.width / image.height).toBeCloseTo(width / height, 1);
  });

  it('shrinks oversized data URLs and refuses to return more than 2 KB', () => {
    const dimensions: number[] = [];
    const canvas = {
      width: 0, height: 0,
      getContext: () => ({ drawImage: vi.fn() }),
      toDataURL(this: { width: number }) { dimensions.push(this.width); return `data:image/jpeg;base64,${'A'.repeat(this.width === 24 ? 2200 : 900)}`; },
    };
    const source = {} as CanvasImageSource;
    const result = createAlbumPlaceholder(source, 600, 400, canvas as unknown as HTMLCanvasElement);
    expect(result?.length).toBeLessThan(1024);
    expect(dimensions).toEqual([24, 16]);
    canvas.toDataURL = () => `data:image/jpeg;base64,${'A'.repeat(2200)}`;
    expect(createAlbumPlaceholder(source, 600, 400, canvas as unknown as HTMLCanvasElement)).toBeNull();
  });

  it('skips tainted canvas data or non-JPEG encoders', () => {
    const canvas = { width: 0, height: 0, getContext: () => ({ drawImage: vi.fn() }), toDataURL: (): string => { throw new Error('SecurityError'); } };
    expect(createAlbumPlaceholder({} as CanvasImageSource, 24, 16, canvas as unknown as HTMLCanvasElement)).toBeNull();
    canvas.toDataURL = () => 'data:image/png;base64,YWJj';
    expect(createAlbumPlaceholder({} as CanvasImageSource, 24, 16, canvas as unknown as HTMLCanvasElement)).toBeNull();
  });
});
