import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Tile } from '@/components/AlbumGrid';
import type { AlbumItem } from '@/lib/album-gallery';
import type { Glow } from '@/lib/glow';

const item: AlbumItem = { id: 'photo', updated_at: '2026-11-23', original_key: 'original', rendered_key: 'rendered', thumbnail_key: 'thumbnail', thumbnail_width: 600, thumbnail_height: 400, original_filename: null, placeholder: null, is_public: true };
const props = { url: 'https://storage.test/photo', disabled: false, onView: vi.fn(), onOpen: vi.fn(), onExport: vi.fn(), onDelete: vi.fn(), onImageError: vi.fn(), onImageLoad: vi.fn() };
const glow: Glow = { v: 1, base: '#c8b89a', blobs: [{ c: '#d0603a', x: 0.3, y: 0.4, rx: 0.5, ry: 0.42, a: 12 }, { c: '#3a70d0', x: 0.7, y: 0.6, rx: 0.6, ry: 0.45, a: -30 }] };
const css = readFileSync('src/app/globals.css', 'utf8');

describe('album tile loading effect', () => {
  it('draws the glow (base, blobs, grain) beneath the pending thumbnail, hidden from assistive technology', () => {
    const html = renderToStaticMarkup(<Tile {...props} item={{ ...item, glow, placeholder: 'data:image/jpeg;base64,YWJj' }} />);
    expect(html).toMatch(/class="photo-glow" aria-hidden="true" style="--glow-base:#c8b89a"/);
    expect(html.match(/class="photo-glow-blob"/g)).toHaveLength(2);
    expect(html).toContain('photo-glow-grain');
    // 흐린 미리보기 이미지는 효과로 대체됐다(겹쳐 보이지 않게)
    expect(html).not.toContain('album-placeholder');
    expect(html.indexOf('photo-glow')).toBeLessThan(html.indexOf('album-image-pending'));
    expect(html).toContain('crossorigin="anonymous"');
  });

  it('pauses the glow of a tile whose thumbnail failed for good', () => {
    expect(renderToStaticMarkup(<Tile {...props} item={{ ...item, glow }} failed />)).toContain('class="photo-glow photo-glow-paused"');
    expect(renderToStaticMarkup(<Tile {...props} item={{ ...item, glow }} />)).not.toContain('photo-glow-paused');
  });

  it('keeps a neutral base without blobs when the photo has no glow yet', () => {
    const html = renderToStaticMarkup(<Tile {...props} item={item} />);
    expect(html).toContain('class="photo-glow"');
    expect(html).not.toContain('--glow-base');
    expect(html).not.toContain('photo-glow-blob');
    expect(css).toMatch(/\.photo-glow\s*\{[^}]*background:\s*var\(--glow-base,\s*var\(--color-background-muted\)\)/);
  });

  it('follows the agreed prototype values in CSS', () => {
    expect(css).toMatch(/\.photo-glow\s*\{[^}]*container-type:\s*inline-size/);
    expect(css).toMatch(/\.photo-glow-blob\s*\{[^}]*filter:\s*blur\(10cqw\);[^}]*opacity:\s*\.88;[^}]*animation:\s*photo-glow-drift var\(--d\) ease-in-out var\(--delay\) infinite alternate/);
    expect(css).toMatch(/radial-gradient\(closest-side, var\(--c\) 0%, color-mix\(in srgb, var\(--c\) 62%, transparent\) 30%, color-mix\(in srgb, var\(--c\) 26%, transparent\) 62%, transparent 100%\)/);
    expect(css).toMatch(/\.photo-glow-grain\s*\{[^}]*mix-blend-mode:\s*soft-light;[^}]*opacity:\s*\.75;[^}]*animation:\s*photo-glow-grain 1s steps\(6\) infinite/);
    expect(css).toMatch(/\.photo-glow-fx\s*\{[^}]*transition:\s*opacity 700ms ease/);
    expect(css).toMatch(/\.album-image-pending\s*\{[^}]*opacity:\s*0;[^}]*transform:\s*scale\(1\.04\)/);
    expect(css).toMatch(/\.collage-photo\s*\{[^}]*overflow:\s*hidden/);
  });

  it('lets the instant classes beat the reduced-motion fade (higher specificity, no lone selector)', () => {
    expect(css).toMatch(/\.album-image\.album-image-no-transition\s*\{\s*transition:\s*none;/);
    expect(css).not.toMatch(/(^|\n|\})\s*\.album-image-no-transition\s*\{/);
    expect(css).toMatch(/\.album-detail-image \.album-detail-instant\s*\{\s*transition:\s*none;/);
    expect(css).toMatch(/\.photo-glow-paused \.photo-glow-blob, \.photo-glow-paused \.photo-glow-grain\s*\{\s*animation-play-state:\s*paused;/);
  });

  it('stops the motion and keeps only a short fade when motion is reduced', () => {
    expect(css).toMatch(/prefers-reduced-motion:\s*reduce\)\s*\{\s*\.photo-glow-blob, \.photo-glow-grain\s*\{\s*animation:\s*none;/);
    // 애니메이션이 꺼져도 번짐은 제자리(중심 정렬)·기울기·크기를 유지한다
    expect(css).toMatch(/\.photo-glow-blob\s*\{[^}]*transform:\s*translate\(-50%, -50%\) rotate\(var\(--ang\)\) scale\(var\(--s0\)\);/);
    expect(css).toMatch(/prefers-reduced-motion:\s*reduce[^@]*\.album-image, \.album-image-pending[^}]*transform:\s*none;[^@]*\.album-image, \.album-detail-rendered\s*\{\s*transition:\s*opacity 200ms ease/);
  });
});
