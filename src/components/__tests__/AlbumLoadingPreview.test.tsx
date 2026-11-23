import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AlbumLoadingPreview } from '@/components/AlbumLoadingPreview';

describe('album editor loading preview', () => {
  it('reserves the thumbnail aspect ratio and hides the blurred placeholder from assistive technology', () => {
    const html = renderToStaticMarkup(<AlbumLoadingPreview placeholder={{ url: '/mock-thumbnail.jpg', width: 600, height: 400 }} />);
    expect(html).toContain('aspect-ratio:600 / 400');
    expect(html).toContain('src="/mock-thumbnail.jpg"');
    expect(html).toContain('alt=""');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('album-detail-skeleton');
    expect(html).toContain('사진 불러오는 중');
  });
  it('keeps an already loaded thumbnail visible after the preview remounts', () => {
    const html = renderToStaticMarkup(<AlbumLoadingPreview placeholder={{ url: '/mock-thumbnail.jpg', width: 600, height: 400, loaded: true }} />);
    expect(html).toContain('src="/mock-thumbnail.jpg"');
    expect(html).not.toContain('album-detail-skeleton');
    expect(html).not.toContain('album-detail-pending');
  });
  it('keeps the skeleton when no cached signed URL is available', () => {
    const html = renderToStaticMarkup(<AlbumLoadingPreview placeholder={{ width: 400, height: 600 }} />);
    expect(html).toContain('aspect-ratio:400 / 600');
    expect(html).toContain('album-detail-skeleton');
    expect(html).not.toContain('<img');
  });
});
