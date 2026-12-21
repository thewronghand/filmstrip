import { GlobalFonts, createCanvas, loadImage } from '@napi-rs/canvas';
import { describe, expect, it } from 'vitest';
import { drawFrame } from '@/lib/frame';
import { calculateLayout } from '@/lib/layout';
import { deriveSlots } from '@/lib/slots';
import { BUILTIN_STRIP_DESIGNS, type StripDesign } from '@/lib/strip-design';

GlobalFonts.registerFromPath(require.resolve('pretendard/dist/web/variable/woff2/PretendardVariable.woff2'), 'Pretendard Variable');

describe('frame renderer', () => {
  it('draws a 6000 × 4000 image with a colored logo and the new strip', async () => {
    const photo = createCanvas(6000, 4000);
    const photoContext = photo.getContext('2d');
    photoContext.fillStyle = '#858581';
    photoContext.fillRect(0, 0, photo.width, photo.height);
    const image = await loadImage(photo.toBuffer('image/png'));
    photo.width = 1;
    photo.height = 1;
    const dimensions = calculateLayout(image.naturalWidth, image.naturalHeight);
    const output = createCanvas(dimensions.width, dimensions.height);
    const context = output.getContext('2d');
    const logo = createCanvas(8, 8);
    const logoContext = logo.getContext('2d');
    logoContext.fillStyle = 'rgb(200, 80, 30)';
    logoContext.fillRect(0, 0, 8, 8);
    const slots = deriveSlots({ date: '2026-11-16', iso: '100', aperture: '', shutter: '', photographer: 'thewronghand', camera: { id: 'cam', brand: 'Brand', model: 'Model', lens: '35mm', logoId: 'generated' } }, { logo: { kind: 'source', source: 'camera' } });
    const layout = drawFrame(context as unknown as CanvasRenderingContext2D, image as unknown as HTMLImageElement, slots, new Map([['generated', logo as unknown as HTMLCanvasElement]]), 1);
    const logoRect = layout.regions.logos[0].rect;
    const centerX = Math.round(logoRect.x + logoRect.width / 2);
    const centerY = Math.round(layout.photoHeight + layout.stripHeight / 2);
    expect(Array.from(context.getImageData(centerX, centerY, 1, 1).data)).toEqual([200, 80, 30, 255]);
    expect(context.getImageData(Math.round(layout.dividers[0]), centerY, 1, 1).data[0]).toBeLessThan(255);
    expect(Array.from(context.getImageData(1, 1, 1, 1).data)).toEqual([133, 133, 129, 255]);
    expect(Array.from(context.getImageData(1, layout.height - 1, 1, 1).data)).toEqual([255, 255, 255, 255]);
    const png = await output.encode('png');
    const jpeg = await output.encode('jpeg', 95);
    expect((await loadImage(png)).naturalWidth).toBe(6000);
    expect((await loadImage(jpeg)).naturalHeight).toBe(4420);
    output.width = 1;
    output.height = 1;
  }, 30000);
  it('omits the divider without a logo and flattens transparent photos only for JPEG', async () => {
    const photo = createCanvas(200, 100);
    const image = await loadImage(photo.toBuffer('image/png'));
    const slots = deriveSlots({ date: '', iso: '', aperture: '', shutter: '', photographer: '' });
    const dimensions = calculateLayout(200, 100);
    const png = createCanvas(dimensions.width, dimensions.height);
    const jpg = createCanvas(dimensions.width, dimensions.height);
    const context = png.getContext('2d');
    const layout = drawFrame(context as unknown as CanvasRenderingContext2D, image as unknown as HTMLImageElement, slots, new Map(), 1);
    drawFrame(jpg.getContext('2d') as unknown as CanvasRenderingContext2D, image as unknown as HTMLImageElement, slots, new Map(), 1, true);
    expect(Array.from(context.getImageData(0, 0, 1, 1).data)).toEqual([0, 0, 0, 0]);
    expect(Array.from(jpg.getContext('2d').getImageData(0, 0, 1, 1).data)).toEqual([255, 255, 255, 255]);
    expect(layout.dividers).toEqual([]);
    // 빈 로고 칸은 히트 영역만 있고 아무것도 그리지 않는다
    const ghost = layout.regions.logos[0];
    expect(ghost.empty).toBe(true);
    expect(Array.from(context.getImageData(Math.round(ghost.rect.x + ghost.rect.width / 2), Math.round(layout.photoHeight + layout.stripHeight / 2), 1, 1).data)).toEqual([255, 255, 255, 255]);
  });
  // 사분면 색: 위왼쪽 빨강(R), 위오른쪽 초록(G), 아래왼쪽 파랑(B), 아래오른쪽 노랑(Y). 결과 사분면 [위왼, 위오, 아래왼, 아래오]
  const R = [255, 0, 0, 255]; const G = [0, 255, 0, 255]; const B = [0, 0, 255, 255]; const Y = [255, 255, 0, 255];
  it.each([
    [0, false, [R, G, B, Y]],
    [90, false, [B, R, Y, G]],
    [180, false, [Y, B, G, R]],
    [270, false, [G, Y, R, B]],
    [0, true, [G, R, Y, B]],
    [90, true, [R, B, G, Y]],
    [180, true, [B, Y, R, G]],
    [270, true, [Y, G, B, R]],
  ] as const)('draws rotate %i° flipX %s as seen on screen, exactly at quadrant edges', async (rotate, flipX, expected) => {
    const photo = createCanvas(200, 100);
    const photoContext = photo.getContext('2d');
    for (const [x, y, color] of [[0, 0, 'rgb(255,0,0)'], [100, 0, 'rgb(0,255,0)'], [0, 50, 'rgb(0,0,255)'], [100, 50, 'rgb(255,255,0)']] as const) {
      photoContext.fillStyle = color; photoContext.fillRect(x, y, 100, 50);
    }
    const image = await loadImage(photo.toBuffer('image/png'));
    const slots = deriveSlots({ date: '', iso: '', aperture: '', shutter: '', photographer: '' });
    const size = rotate % 180 ? { width: 100, height: 200 } : { width: 200, height: 100 };
    const dimensions = calculateLayout(size.width, size.height);
    const output = createCanvas(dimensions.width, dimensions.height);
    const context = output.getContext('2d');
    const layout = drawFrame(context as unknown as CanvasRenderingContext2D, image as unknown as HTMLImageElement, slots, new Map(), 1, true, { rotate, flipX });
    expect(layout).toMatchObject({ width: size.width, photoHeight: size.height });
    const pixel = (x: number, y: number) => Array.from(context.getImageData(x, y, 1, 1).data);
    const midX = size.width / 2; const midY = size.height / 2;
    const last = { x: size.width - 1, y: size.height - 1 };
    // 각 사분면의 모서리와 경계 바로 옆 픽셀까지 섞임 없이 정확한 색
    const quadrants = [
      [[0, 0], [midX - 1, midY - 1]],
      [[midX, 0], [last.x, midY - 1]],
      [[0, midY], [midX - 1, last.y]],
      [[midX, midY], [last.x, last.y]],
    ];
    quadrants.forEach((points, index) => { for (const [x, y] of points) expect(pixel(x, y)).toEqual(expected[index]); });
    // 띠는 변환된 사진 바로 아래부터
    expect(pixel(1, layout.photoHeight)).toEqual([255, 255, 255, 255]);
  });
  it('draws two logos side by side with dividers', async () => {
    const photo = createCanvas(3000, 1000);
    const image = await loadImage(photo.toBuffer('image/png'));
    const swatch = (color: string) => { const canvas = createCanvas(8, 8); const c = canvas.getContext('2d'); c.fillStyle = color; c.fillRect(0, 0, 8, 8); return canvas as unknown as HTMLCanvasElement; };
    const design: StripDesign = { ...BUILTIN_STRIP_DESIGNS.classic, id: 'two', logos: [{ source: 'camera', priority: 2 }, { source: 'film', priority: 2 }] };
    const slots = deriveSlots({ date: '', iso: '', aperture: '', shutter: '', photographer: '', camera: { id: 'c', brand: 'C', model: 'M', lens: '', logoId: 'camera-logo' }, film: { id: 'f', brand: 'F', name: 'N', iso: 200, logoId: 'film-logo' } }, { design });
    const dimensions = calculateLayout(3000, 1000);
    const output = createCanvas(dimensions.width, dimensions.height);
    const context = output.getContext('2d');
    const layout = drawFrame(context as unknown as CanvasRenderingContext2D, image as unknown as HTMLImageElement, slots, new Map([['camera-logo', swatch('rgb(200, 0, 0)')], ['film-logo', swatch('rgb(0, 0, 200)')]]), 1, true);
    const centerY = Math.round(layout.photoHeight + layout.stripHeight / 2);
    const at = (index: number) => { const rect = layout.regions.logos[index].rect; return Array.from(context.getImageData(Math.round(rect.x + rect.width / 2), centerY, 1, 1).data); };
    expect(at(0)).toEqual([200, 0, 0, 255]);
    expect(at(1)).toEqual([0, 0, 200, 255]);
    expect(layout.dividers).toHaveLength(2);
    // 로고 칸은 로고 실제 폭(정사각 로고 = 로고 높이)이고, 구분선은 로고에서 간격 하나만큼 떨어진다
    for (const [index, region] of layout.regions.logos.entries()) {
      expect(region.rect.width).toBeCloseTo(layout.logoHeight, 6);
      expect(layout.dividers[index] - (region.rect.x + region.rect.width)).toBeCloseTo(layout.stripHeight * 0.2, 6);
    }
    for (const x of layout.dividers) expect(context.getImageData(Math.round(x), centerY, 1, 1).data[0]).toBeLessThan(255);
  });
  it('shows camera and film logos together on a wide photo and drops the film logo first on a narrow one', async () => {
    // 가로로 긴 워드마크 로고(4:1) — 로고 칸 최대 폭을 쓴다
    const wordmark = createCanvas(64, 16) as unknown as HTMLCanvasElement;
    const logos = new Map([['camera-logo', wordmark], ['film-logo', wordmark]]);
    const slots = deriveSlots({ date: '2026-11-16', iso: '400', aperture: '', shutter: '', photographer: 'thewronghand', camera: { id: 'c', brand: 'Kyocera', model: 'Samurai', lens: '25-75mm F3.5-4.3', logoId: 'camera-logo' }, film: { id: 'f', brand: 'Kodak', name: 'Portra 400', iso: 400, logoId: 'film-logo' } }, { design: BUILTIN_STRIP_DESIGNS['dual-logo'] });
    const render = async (width: number, height: number) => {
      const image = await loadImage(createCanvas(width, height).toBuffer('image/png'));
      const output = createCanvas(width, height + calculateLayout(width, height).stripHeight);
      return drawFrame(output.getContext('2d') as unknown as CanvasRenderingContext2D, image as unknown as HTMLImageElement, slots, logos, 1);
    };
    const wide = await render(1500, 1000);
    expect(wide.regions.logos.filter((logo) => !logo.empty)).toHaveLength(2);
    expect(wide.hidden).toEqual([]);
    const narrow = await render(1000, 1500);
    // 렌즈 다음으로 필름 로고(우선순위 3)가 빠지고 카메라 로고는 남는다
    expect(narrow.hidden).toEqual([{ kind: 'field', slot: 'bottomRight', field: 'lens' }, { kind: 'logo', key: 'logo2' }]);
    expect(narrow.regions.logos.filter((logo) => !logo.empty).map((logo) => logo.key)).toEqual(['logo']);
  }, 30000);
  it('sizes text logos to their measured width and keeps the full width for logos that have not loaded', async () => {
    const image = await loadImage(createCanvas(3000, 1000).toBuffer('image/png'));
    const design = BUILTIN_STRIP_DESIGNS['dual-logo'];
    const base = { date: '', iso: '', aperture: '', shutter: '', photographer: '' };
    const render = (slots: ReturnType<typeof deriveSlots>) => {
      const output = createCanvas(3000, 1000 + calculateLayout(3000, 1000).stripHeight);
      return drawFrame(output.getContext('2d') as unknown as CanvasRenderingContext2D, image as unknown as HTMLImageElement, slots, new Map(), 1);
    };
    // 글자 로고: 짧은 글자는 좁은 칸, 구분선은 간격 하나만큼 떨어진다
    const text = render(deriveSlots({ ...base, camera: { id: 'c', brand: 'K', model: 'M', lens: '' }, film: { id: 'f', brand: 'Kodak', name: 'N', iso: 200 } }, { design }));
    const [short, long] = text.regions.logos;
    expect(short.rect.width).toBeGreaterThan(0);
    expect(short.rect.width).toBeLessThan(long.rect.width);
    expect(long.rect.width).toBeLessThan(text.stripHeight * 1.6);
    expect(text.dividers[0] - (short.rect.x + short.rect.width)).toBeCloseTo(text.stripHeight * 0.2, 6);
    // 아직 못 불러온 이미지 로고: 최대 폭(띠 높이×1.6)을 잡아 둔다
    const pending = render(deriveSlots({ ...base, camera: { id: 'c', brand: 'C', model: 'M', lens: '', logoId: 'camera-logo' }, film: { id: 'f', brand: 'F', name: 'N', iso: 200, logoId: 'film-logo' } }, { design }));
    for (const region of pending.regions.logos) expect(region.rect.width).toBeCloseTo(pending.stripHeight * 1.6, 6);
  });
  it('hides the same elements in the preview scale and at any resolution of the same aspect ratio', async () => {
    const slots = deriveSlots({ date: '2026-11-16', iso: '400', aperture: '5.6', shutter: '1/500', photographer: 'thewronghand', camera: { id: 'c', brand: 'Kyocera', model: 'Samurai', lens: '25-75mm F3.5-4.3' }, film: { id: 'f', brand: 'Fujifilm', name: 'Superia X-TRA 400', iso: 400 } });
    const results = [];
    for (const [width, height, scale] of [[667, 1000, 1], [2000, 3000, 1], [4000, 6000, 1], [4000, 6000, 0.25]] as const) {
      const image = await loadImage(createCanvas(width, height).toBuffer('image/png'));
      const output = createCanvas(Math.round(width * scale), Math.round((height + calculateLayout(width, height).stripHeight) * scale));
      const layout = drawFrame(output.getContext('2d') as unknown as CanvasRenderingContext2D, image as unknown as HTMLImageElement, slots, new Map(), scale);
      results.push({ hidden: layout.hidden, texts: layout.texts });
    }
    // 세로 사진은 기본 디자인에서 무언가 빠진다(이 값들로는 렌즈)
    expect(results[0].hidden.length).toBeGreaterThan(0);
    for (const result of results) expect(result).toEqual(results[0]);
  }, 30000);
});
