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
});
