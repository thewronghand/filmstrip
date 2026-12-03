import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AlbumLoadingPreview } from '@/components/AlbumLoadingPreview';
import type { Glow } from '@/lib/glow';

const glow: Glow = { v: 1, base: '#c8b89a', blobs: [{ c: '#d0603a', x: 0.3, y: 0.4, rx: 0.5, ry: 0.42, a: 12 }] };

describe('album editor loading preview', () => {
  it('reserves the thumbnail aspect ratio and draws the glow hidden from assistive technology', () => {
    const html = renderToStaticMarkup(<AlbumLoadingPreview placeholder={{ id: 'photo', width: 600, height: 400, glow }} />);
    expect(html).toContain('aspect-ratio:600 / 400');
    expect(html).toMatch(/class="photo-glow"[^>]*aria-hidden="true"[^>]*--glow-base:#c8b89a/);
    expect(html).toContain('class="photo-glow-blob"');
    expect(html).toContain('--c:#d0603a');
    expect(html).toContain('photo-glow-grain');
    // 흐린 썸네일·스켈레톤·칸 안 문구는 효과로 대체됐다
    expect(html).not.toContain('<img');
    expect(html).not.toContain('album-detail-skeleton');
    expect(html).not.toContain('사진 불러오는 중');
  });
  it('falls back to a neutral base without blobs when no glow is available', () => {
    const html = renderToStaticMarkup(<AlbumLoadingPreview placeholder={{ id: 'photo', width: 400, height: 600 }} />);
    expect(html).toContain('aspect-ratio:400 / 600');
    expect(html).toContain('class="photo-glow"');
    expect(html).not.toContain('--glow-base');
    expect(html).not.toContain('photo-glow-blob');
  });
});
