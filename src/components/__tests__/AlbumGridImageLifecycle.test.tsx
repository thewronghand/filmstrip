// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AlbumItem } from '@/lib/album-gallery';

vi.mock('@astryxdesign/core/Icon', () => ({ Icon: () => null }));
vi.mock('@astryxdesign/core/IconButton', () => ({ IconButton: () => null }));
import { Tile } from '@/components/AlbumGrid';

const item: AlbumItem = { id: 'photo', updated_at: '2026-11-23', original_key: 'original', rendered_key: 'rendered', thumbnail_key: 'thumbnail', thumbnail_width: 600, thumbnail_height: 400, original_filename: null, placeholder: 'data:image/jpeg;base64,YWJj', is_public: true };
const callbacks = { onView: vi.fn(), onOpen: vi.fn(), onExport: vi.fn(), onDelete: vi.fn(), onImageError: vi.fn(), onImageLoad: vi.fn() };
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  for (const callback of Object.values(callbacks)) callback.mockReset();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function render(url: string) { act(() => root.render(<Tile {...callbacks} item={item} url={url} disabled={false} />)); }
function images() { return [...container.querySelectorAll<HTMLImageElement>('img.album-image')]; }
function fire(image: HTMLImageElement, event: string) { act(() => image.dispatchEvent(new Event(event))); }

describe('album thumbnail lifecycle', () => {
  it('keeps the loaded image visible until a renewed signed URL has loaded', () => {
    render('https://storage.test/old');
    expect(images()[0].className).toContain('album-image-pending');
    fire(images()[0], 'load');
    expect(images()[0].className).not.toContain('album-image-pending');
    render('https://storage.test/new');
    expect(images().map((image) => image.getAttribute('src'))).toEqual(['https://storage.test/old', 'https://storage.test/new']);
    expect(images()[0].className).not.toContain('album-image-pending');
    expect(images()[1].className).toContain('album-image-pending');
    fire(images()[1], 'load');
    expect(images().map((image) => image.getAttribute('src'))).toEqual(['https://storage.test/new']);
    expect(images()[0].className).toContain('album-image-no-transition');
    expect(callbacks.onImageLoad).toHaveBeenCalledTimes(2);
  });

  it('falls back to a display-only image if a CORS request fails', () => {
    render('https://storage.test/cached-no-cors');
    expect(images()[0].crossOrigin).toBe('anonymous');
    fire(images()[0], 'error');
    expect(images()).toHaveLength(1);
    expect(images()[0].getAttribute('src')).toBe('https://storage.test/cached-no-cors');
    expect(images()[0].crossOrigin).toBeNull();
    expect(callbacks.onImageError).not.toHaveBeenCalled();
    fire(images()[0], 'load');
    expect(images()[0].className).not.toContain('album-image-pending');
    expect(callbacks.onImageLoad).toHaveBeenCalledWith(images()[0]);
  });

  it('keeps the old thumbnail visible while a renewed URL falls back from CORS', () => {
    render('https://storage.test/old');
    fire(images()[0], 'load');
    render('https://storage.test/new');
    fire(images()[1], 'error');
    expect(images().map((image) => image.getAttribute('src'))).toEqual(['https://storage.test/old', 'https://storage.test/new']);
    expect(images()[0].className).not.toContain('album-image-pending');
    expect(images()[1].crossOrigin).toBeNull();
    expect(images()[1].className).toContain('album-image-pending');
    fire(images()[1], 'load');
    expect(images().map((image) => image.getAttribute('src'))).toEqual(['https://storage.test/new']);
    expect(images()[0].className).toContain('album-image-no-transition');
  });

  it('invokes the existing URL retry if the display-only image also fails', () => {
    render('https://storage.test/unavailable');
    fire(images()[0], 'error');
    fire(images()[0], 'error');
    expect(callbacks.onImageError).toHaveBeenCalledOnce();
  });

  it('fades the glow out after the first thumbnail loads and then removes it', () => {
    render('https://storage.test/fresh');
    expect(container.querySelector('.photo-glow')).not.toBeNull();
    fire(images()[0], 'load');
    expect(images()[0].className).toBe('album-image');
    const glow = container.querySelector('.photo-glow')!;
    expect(glow.className).toContain('photo-glow-fading');
    const fx = glow.querySelector('.photo-glow-fx')!;
    act(() => { fx.dispatchEvent(Object.assign(new Event('transitionend', { bubbles: true }), { propertyName: 'opacity' })); });
    expect(container.querySelector('.photo-glow')).toBeNull();
  });

  it('removes the glow even without a transitionend event', () => {
    vi.useFakeTimers();
    try {
      render('https://storage.test/fresh');
      fire(images()[0], 'load');
      expect(container.querySelector('.photo-glow-fading')).not.toBeNull();
      act(() => { vi.advanceTimersByTime(1000); });
      expect(container.querySelector('.photo-glow')).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('waits for decode before revealing the photo and fading the glow', async () => {
    let finish: () => void = () => {};
    const decode = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    // jsdom에는 decode가 없다 — 브라우저처럼 붙인다
    Object.defineProperty(HTMLImageElement.prototype, 'decode', { value: decode, configurable: true });
    try {
      render('https://storage.test/decoding');
      fire(images()[0], 'load');
      expect(decode).toHaveBeenCalledOnce();
      expect(images()[0].className).toContain('album-image-pending');
      expect(container.querySelector('.photo-glow-fading')).toBeNull();
      await act(async () => { finish(); await Promise.resolve(); });
      expect(images()[0].className).toBe('album-image');
      expect(container.querySelector('.photo-glow-fading')).not.toBeNull();
    } finally { delete (HTMLImageElement.prototype as { decode?: unknown }).decode; }
  });

  it('shows an already loaded (cached) thumbnail at once without the glow', () => {
    const complete = vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
    const width = vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(600);
    try {
      render('https://storage.test/cached');
      expect(container.querySelector('.photo-glow')).toBeNull();
      expect(images()[0].className).toContain('album-image-no-transition');
      expect(images()[0].className).not.toContain('album-image-pending');
    } finally { complete.mockRestore(); width.mockRestore(); }
  });
});
