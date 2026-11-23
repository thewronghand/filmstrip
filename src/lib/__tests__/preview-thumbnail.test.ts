import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPreviewThumbnail } from '@/lib/preview-thumbnail';

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('preview thumbnails', () => {
  it('uses a reduced bitmap and releases the bitmap and canvas', async () => {
    const bitmap = { width: 160, height: 80, close: vi.fn() };
    const drawImage = vi.fn();
    const canvas = { width: 0, height: 0, getContext: () => ({ drawImage }), toBlob: (callback: (blob: Blob) => void) => callback(new Blob(['thumb'])) };
    const decode = vi.fn(async () => bitmap);
    const createObjectURL = vi.fn(() => 'blob:preview');
    vi.stubGlobal('createImageBitmap', decode);
    vi.stubGlobal('document', { createElement: () => canvas });
    vi.stubGlobal('URL', { createObjectURL });
    const original = new Blob(['original']);
    expect(await createPreviewThumbnail(original)).toBe('blob:preview');
    expect(decode).toHaveBeenCalledWith(original, expect.objectContaining({ resizeWidth: 160 }));
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0);
    expect(bitmap.close).toHaveBeenCalledOnce();
    expect([canvas.width, canvas.height]).toEqual([1, 1]);
  });
  it('releases the bitmap and canvas if thumbnail encoding fails', async () => {
    const bitmap = { width: 160, height: 80, close: vi.fn() };
    const canvas = { width: 0, height: 0, getContext: () => ({ drawImage: vi.fn() }), toBlob: (callback: (blob: Blob | null) => void) => callback(null) };
    vi.stubGlobal('createImageBitmap', vi.fn(async () => bitmap));
    vi.stubGlobal('document', { createElement: () => canvas });
    await expect(createPreviewThumbnail(new Blob(['original']))).rejects.toThrow();
    expect(bitmap.close).toHaveBeenCalledOnce();
    expect([canvas.width, canvas.height]).toEqual([1, 1]);
  });
});
