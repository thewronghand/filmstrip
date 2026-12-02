import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InstaExportDialog } from '@/components/InstaExportDialog';
import type { AlbumItem } from '@/lib/album-gallery';
import { afterShareOutcome, type ExportPlatform } from '@/lib/export-platform';
import { CHROME_PIXEL_LIMIT, instaFilename, instaPadLayout, instaSizeText } from '@/lib/insta-pad';

const item = (id: string): AlbumItem => ({ id, updated_at: '2026-12-01T00:00:00Z', original_key: `o/${id}`, rendered_key: `r/${id}`, thumbnail_key: `t/${id}`, thumbnail_width: 10, thumbnail_height: 10, original_filename: `${id}.jpg`, placeholder: null, is_public: true });
const render = (platform: ExportPlatform, fileShare: boolean, count = 1) => {
  const items = Array.from({ length: count }, (_, index) => item(String.fromCharCode(97 + index)));
  return renderToStaticMarkup(<InstaExportDialog items={items} names={items.map((entry) => `${entry.id}-filmstrip.jpg`)} platform={platform} fileShare={fileShare} onClose={() => {}} />);
};
const buttons = (html: string) => ['내보내기', '저장', '공유'].filter((label) => html.includes(`aria-label="${label}"`));
afterEach(() => vi.unstubAllGlobals());

describe('InstaExportDialog', () => {
  it('shows the platform export buttons', () => {
    expect(buttons(render('desktop', true))).toEqual(['내보내기']);
    expect(buttons(render('android', true))).toEqual(['저장', '공유']);
    expect(buttons(render('android', false))).toEqual(['저장']);
    expect(buttons(render('ios', true))).toEqual(['공유']);
  });
  it('shows paging only for several photos', () => {
    expect(render('desktop', true)).not.toContain('1 / 1');
    const html = render('desktop', true, 3);
    expect(html).toContain('1 / 3');
    expect(html).toContain('aria-label="이전"');
    expect(html).toContain('aria-label="다음"');
  });
  it('starts with the remembered ratio and color', () => {
    vi.stubGlobal('window', { localStorage: { getItem: () => JSON.stringify({ ratio: '4:5', color: 'black' }), setItem: () => {} } });
    const html = render('desktop', true);
    expect(html).toMatch(/aria-checked="true" data-value="4:5"/);
    expect(html).toMatch(/aria-checked="true" data-value="black"/);
  });
  it('reflects the chosen ratio in filename and size text', () => {
    const name = 'scan-filmstrip.jpg';
    const square = instaPadLayout(3000, 2000, '1:1', CHROME_PIXEL_LIMIT);
    const portrait = instaPadLayout(3000, 2000, '4:5', CHROME_PIXEL_LIMIT);
    expect([instaFilename(name, '1:1'), instaSizeText(square.canvasWidth, square.canvasHeight)]).toEqual(['scan-filmstrip_ig_1x1.jpg', '3000 × 3000']);
    expect([instaFilename(name, '4:5'), instaSizeText(portrait.canvasWidth, portrait.canvasHeight)]).toEqual(['scan-filmstrip_ig_4x5.jpg', '3000 × 3750']);
  });
  it('maps share outcomes: cancel keeps the bundle, success moves on or clears', () => {
    expect(afterShareOutcome('cancelled', true)).toBe('keep');
    expect(afterShareOutcome('shared', true)).toBe('next');
    expect(afterShareOutcome('shared', false)).toBe('clear');
  });
});
