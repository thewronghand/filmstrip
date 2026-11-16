import { FRAME_FONT } from '@/lib/font';
import { calculateLayout, type FrameLayout } from '@/lib/layout';
import type { FrameSlots } from '@/lib/slots';

export function drawFrame(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  slots: FrameSlots,
  logo: HTMLImageElement | HTMLCanvasElement | null,
  scale: number,
  flattenTransparency = false,
): FrameLayout {
  const base = calculateLayout(image.naturalWidth, image.naturalHeight);
  ctx.save();
  ctx.font = `600 ${base.fontSize}px ${FRAME_FONT}`;
  const topRightWidth = ctx.measureText(slots.topRight).width;
  ctx.font = `400 ${base.lowerFontSize}px ${FRAME_FONT}`;
  const bottomRightWidth = ctx.measureText(slots.bottomRight).width;
  const layout = calculateLayout(image.naturalWidth, image.naturalHeight, { topRightWidth, bottomRightWidth });
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, layout.width, layout.height);
  if (flattenTransparency) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, layout.width, layout.height);
  }
  ctx.drawImage(image, 0, 0, layout.width, layout.photoHeight);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, layout.photoHeight, layout.width, layout.stripHeight);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#242424';
  ctx.font = `600 ${layout.fontSize}px ${FRAME_FONT}`;
  ctx.fillText(slots.topLeft, layout.regions.topLeft.x, layout.upperY, layout.regions.topLeft.width);
  ctx.fillText(slots.topRight, layout.regions.topRight.x, layout.upperY, layout.regions.topRight.width);
  ctx.fillStyle = '#777777';
  ctx.font = `400 ${layout.lowerFontSize}px ${FRAME_FONT}`;
  ctx.fillText(slots.bottomLeft, layout.regions.bottomLeft.x, layout.lowerY, layout.regions.bottomLeft.width);
  ctx.fillText(slots.bottomRight, layout.regions.bottomRight.x, layout.lowerY, layout.regions.bottomRight.width);
  if (slots.logo.kind !== 'none') {
    ctx.strokeStyle = '#c8c8c8';
    ctx.lineWidth = Math.max(1, layout.stripHeight * 0.006);
    ctx.beginPath();
    ctx.moveTo(layout.dividerX, layout.dividerTop);
    ctx.lineTo(layout.dividerX, layout.dividerTop + layout.dividerHeight);
    ctx.stroke();
    const area = layout.regions.logo;
    const centerX = area.x + area.width / 2;
    const centerY = layout.photoHeight + layout.stripHeight / 2;
    if (slots.logo.kind === 'image' && logo && logo.width && logo.height) {
      const ratio = Math.min(area.width / logo.width, layout.logoHeight / logo.height);
      const w = logo.width * ratio;
      const h = logo.height * ratio;
      ctx.drawImage(logo, centerX - w / 2, centerY - h / 2, w, h);
    } else if (slots.logo.kind === 'text') {
      ctx.fillStyle = '#242424';
      ctx.font = `700 ${layout.fontSize * 1.12}px ${FRAME_FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(slots.logo.text, centerX, centerY, area.width);
    }
  }
  ctx.restore();
  return layout;
}
