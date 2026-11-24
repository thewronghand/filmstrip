import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Tile } from '@/components/AlbumGrid';
import type { AlbumItem } from '@/lib/album-gallery';

const item: AlbumItem = { id: 'photo', updated_at: '2026-11-23', original_key: 'original', rendered_key: 'rendered', thumbnail_key: 'thumbnail', thumbnail_width: 600, thumbnail_height: 400, original_filename: null, placeholder: null, is_public: true };
const props = { url: 'https://storage.test/photo', disabled: false, onView: vi.fn(), onOpen: vi.fn(), onExport: vi.fn(), onDelete: vi.fn(), onImageError: vi.fn(), onImageLoad: vi.fn() };

describe('album tile placeholder', () => {
  it('renders an accessible-hidden blurred image beneath the pending thumbnail', () => {
    const html = renderToStaticMarkup(<Tile {...props} item={{ ...item, placeholder: 'data:image/jpeg;base64,YWJj' }} />);
    expect(html).toMatch(/class="album-placeholder"[^>]*src="data:image\/jpeg;base64,YWJj"[^>]*alt=""[^>]*aria-hidden="true"/);
    expect(html).toContain('album-image-pending');
    expect(html).toContain('crossorigin="anonymous"');
    const css = readFileSync('src/app/globals.css', 'utf8');
    expect(css).toMatch(/\.album-placeholder\s*\{[^}]*object-fit:\s*cover;[^}]*filter:\s*blur\(/);
    expect(css).toMatch(/\.collage-photo\s*\{[^}]*overflow:\s*hidden/);
    expect(css).toMatch(/prefers-reduced-motion:\s*reduce[^}]*\.album-image[^}]*transition:\s*none/s);
  });

  it('keeps the muted tile background when no placeholder exists', () => {
    const html = renderToStaticMarkup(<Tile {...props} item={item} />);
    expect(html).not.toContain('album-placeholder');
    expect(readFileSync('src/app/globals.css', 'utf8')).toMatch(/\.collage-photo\s*\{[^}]*background:\s*var\(--color-background-muted\)/);
  });
});
