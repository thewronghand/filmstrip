import { GlobalFonts, createCanvas, loadImage } from '@napi-rs/canvas';
import { describe, expect, it } from 'vitest';
import { drawFrame } from '@/lib/frame';
import { calculateLayout } from '@/lib/layout';
import { deriveSlots } from '@/lib/slots';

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
    const layout = drawFrame(context as unknown as CanvasRenderingContext2D, image as unknown as HTMLImageElement, slots, logo as unknown as HTMLCanvasElement, 1);
    const centerX = Math.round(layout.regions.logo.x + layout.regions.logo.width / 2);
    const centerY = Math.round(layout.photoHeight + layout.stripHeight / 2);
    expect(Array.from(context.getImageData(centerX, centerY, 1, 1).data)).toEqual([200, 80, 30, 255]);
    expect(context.getImageData(Math.round(layout.dividerX), centerY, 1, 1).data[0]).toBeLessThan(255);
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
    const layout = drawFrame(context as unknown as CanvasRenderingContext2D, image as unknown as HTMLImageElement, slots, null, 1);
    drawFrame(jpg.getContext('2d') as unknown as CanvasRenderingContext2D, image as unknown as HTMLImageElement, slots, null, 1, true);
    expect(Array.from(context.getImageData(0, 0, 1, 1).data)).toEqual([0, 0, 0, 0]);
    expect(Array.from(jpg.getContext('2d').getImageData(0, 0, 1, 1).data)).toEqual([255, 255, 255, 255]);
    expect(Array.from(context.getImageData(Math.round(layout.dividerX), Math.round(layout.photoHeight + layout.stripHeight / 2), 1, 1).data)).toEqual([255, 255, 255, 255]);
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
    const layout = drawFrame(context as unknown as CanvasRenderingContext2D, image as unknown as HTMLImageElement, slots, null, 1, true, { rotate, flipX });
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
});
