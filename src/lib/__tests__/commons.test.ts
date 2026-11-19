import { afterEach, expect, it, vi } from 'vitest';
import { clipboardImage, defaultLogoSearch, downloadLogo, emptyLogoSearch, googleLogoSearchUrl, logoDimensions, prepareUploadedLogo, searchLogos, svgViewBoxSize, updateLogoSearch } from '@/lib/commons';
import { loadImage } from '@/lib/download';

vi.mock('@/lib/download', () => ({ loadImage: vi.fn() }));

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
  const { candidates: results } = await searchLogos('Minolta');
  expect(new URL(String(api.mock.calls[0][0])).searchParams.get('gsrsearch')).toBe('Minolta');
  expect(results.map((item) => item.title)).toEqual(['File:first.svg', 'File:second.svg']);
  await downloadLogo(results[0]);
  expect(String(api.mock.calls[1][0])).toContain('iiurlwidth=2000');
  expect(api.mock.calls[2][0]).toBe('https://thumb/2000.png');
});
it('passes the Commons continuation and starts a new search without an offset', async () => {
  const api = vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ continue: { gsroffset: 24, continue: 'gsroffset||' }, query: { pages: {} } })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ query: { pages: {} } })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ query: { pages: {} } })));
  vi.stubGlobal('fetch', api);
  const first = await searchLogos('Minolta logo');
  await searchLogos('Minolta logo', first.continuation);
  await searchLogos('Kodak logo');
  const next = new URL(String(api.mock.calls[1][0])).searchParams;
  expect(next.get('gsrsearch')).toBe('Minolta logo');
  expect(next.get('gsroffset')).toBe('24');
  expect(next.get('continue')).toBe('gsroffset||');
  const fresh = new URL(String(api.mock.calls[2][0])).searchParams;
  expect(fresh.get('gsrsearch')).toBe('Kodak logo');
  expect(fresh.has('gsroffset')).toBe(false);
  expect(fresh.has('continue')).toBe(false);
});
it('appends pages for the same query and resets results and continuation for a new query', () => {
  const one = { title: 'one', thumbUrl: 'thumb/one', sourceUrl: 'source/one' };
  const two = { title: 'two', thumbUrl: 'thumb/two', sourceUrl: 'source/two' };
  const continuation = { gsroffset: 24, continue: 'gsroffset||' };
  const first = updateLogoSearch(emptyLogoSearch, 'Minolta', { candidates: [one], continuation }, false);
  const more = updateLogoSearch(first, 'Minolta', { candidates: [one, two], continuation }, true);
  expect(more.candidates).toEqual([one, two]);
  const fresh = updateLogoSearch(more, 'Kodak', { candidates: [two] }, true);
  expect(fresh).toEqual({ term: 'Kodak', candidates: [two] });
  expect(fresh.continuation).toBeUndefined();
});
it('builds a Google image search from the field or the brand fallback', () => {
  expect(googleLogoSearchUrl('필름 로고 & X', 'Kodak')).toBe('https://www.google.com/search?tbm=isch&q=%ED%95%84%EB%A6%84%20%EB%A1%9C%EA%B3%A0%20%26%20X');
  expect(googleLogoSearchUrl(' Kodak ', 'Minolta')).toBe('https://www.google.com/search?tbm=isch&q=%20Kodak%20');
  expect(googleLogoSearchUrl('  ', ' Minolta ')).toBe('https://www.google.com/search?tbm=isch&q=Minolta%20logo');
});
it('ignores text clipboard items and finds an image file', () => {
  const file = new File(['image'], 'paste.png', { type: 'image/png' });
  const text = { kind: 'string', type: 'text/plain', getAsFile: () => null };
  const image = { kind: 'file', type: 'image/png', getAsFile: () => file };
  expect(clipboardImage([text])).toBeNull();
  expect(clipboardImage([text, image])).toBe(file);
});
it('limits logo dimensions without enlarging small images', () => {
  expect(logoDimensions(4000, 1000)).toEqual({ width: 2000, height: 500 });
  expect(logoDimensions(400, 800)).toEqual({ width: 400, height: 800 });
  expect(logoDimensions(1, 10000)).toEqual({ width: 1, height: 2000 });
  expect(() => logoDimensions(0, 100)).toThrow();
  expect(logoDimensions(100, 30, true)).toEqual({ width: 2000, height: 600 });
  expect(svgViewBoxSize('<svg viewBox="0 0 152 76"></svg>')).toEqual({ width: 152, height: 76 });
  expect(svgViewBoxSize('<svg></svg>')).toEqual({ width: 0, height: 0 });
});
it('rasterizes an SVG at the bounded dimensions and preserves a small raster', async () => {
  vi.mocked(loadImage).mockResolvedValueOnce({ naturalWidth: 4000, naturalHeight: 1000 } as HTMLImageElement)
    .mockResolvedValueOnce({ naturalWidth: 200, naturalHeight: 100 } as HTMLImageElement);
  const png = new Blob(['png'], { type: 'image/png' });
  const drawImage = vi.fn();
  const canvas = { width: 0, height: 0, getContext: () => ({ drawImage }), toBlob: (done: (blob: Blob) => void) => done(png) };
  vi.stubGlobal('document', { createElement: () => canvas });
  const svg = new File(['svg'], 'logo.svg', { type: 'image/svg+xml' });
  expect(await prepareUploadedLogo(svg)).toBe(png);
  expect([canvas.width, canvas.height]).toEqual([2000, 500]);
  expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 2000, 500);
  const raster = new File(['jpg'], 'logo.jpg', { type: 'image/jpeg' });
  expect(await prepareUploadedLogo(raster)).toBe(raster);
});
it('rejects unsupported and oversized uploaded files before decoding', async () => {
  vi.mocked(loadImage).mockClear();
  await expect(prepareUploadedLogo(new File(['text'], 'note.txt', { type: 'text/plain' }))).rejects.toThrow('이미지 파일만 올릴 수 있습니다.');
  await expect(prepareUploadedLogo(new File([new Uint8Array(20 * 1024 * 1024 + 1)], 'large.png', { type: 'image/png' }))).rejects.toThrow('이미지는 20MB 이하여야 합니다.');
  expect(loadImage).not.toHaveBeenCalled();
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
