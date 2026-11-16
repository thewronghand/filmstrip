import { afterEach, expect, it, vi } from 'vitest';
import { defaultLogoSearch, downloadLogo, searchLogos } from '@/lib/commons';

afterEach(() => vi.unstubAllGlobals());
it('keeps search relevance order and asks for large raster thumbnails for SVG', async () => {
  const api = vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ query: { pages: {
      '1': { index: 2, title: 'File:second.svg', imageinfo: [{ thumburl: 'https://thumb/second.png', descriptionurl: 'https://commons.wikimedia.org/second' }] },
      '2': { index: 1, title: 'File:first.svg', imageinfo: [{ thumburl: 'https://thumb/first.png', descriptionurl: 'https://commons.wikimedia.org/first' }] },
    } } })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ query: { pages: { '1': { imageinfo: [{ mime: 'image/svg+xml', width: 200, url: 'https://original/logo.svg', thumburl: 'https://thumb/2000.png' }] } } } })))
    .mockResolvedValueOnce(new Response(new Blob(['generated'], { type: 'image/png' })));
  vi.stubGlobal('fetch', api);
  const results = await searchLogos('Minolta');
  expect(new URL(String(api.mock.calls[0][0])).searchParams.get('gsrsearch')).toBe('Minolta');
  expect(results.map((item) => item.title)).toEqual(['File:first.svg', 'File:second.svg']);
  await downloadLogo(results[0]);
  expect(String(api.mock.calls[1][0])).toContain('iiurlwidth=2000');
  expect(api.mock.calls[2][0]).toBe('https://thumb/2000.png');
});
it('builds the default search separately and rejects an empty query', async () => {
  expect(defaultLogoSearch(' Minolta ')).toBe('Minolta logo');
  expect(defaultLogoSearch('  ')).toBe('');
  const api = vi.fn();
  vi.stubGlobal('fetch', api);
  await expect(searchLogos('  ')).rejects.toThrow('로고 검색어를 입력해 주세요.');
  expect(api).not.toHaveBeenCalled();
});
it('uses the original when a raster logo is smaller than the target', async () => {
  const api = vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ query: { pages: { '1': { imageinfo: [{ mime: 'image/png', width: 300, url: 'https://original/logo.png', thumburl: 'https://thumb/logo.png' }] } } } })))
    .mockResolvedValueOnce(new Response(new Blob(['generated'], { type: 'image/png' })));
  vi.stubGlobal('fetch', api);
  await downloadLogo({ title: 'File:logo.png', thumbUrl: 'https://thumb/logo.png', sourceUrl: 'https://commons.wikimedia.org/logo' });
  expect(api.mock.calls[1][0]).toBe('https://original/logo.png');
});
