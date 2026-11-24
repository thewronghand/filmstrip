import { FRAME_FONT } from '@/lib/font';
import { calculateLayout, type FrameLayout } from '@/lib/layout';
import type { FrameSlots } from '@/lib/slots';
import { DEFAULT_TRANSFORM, isDefaultTransform, transformedSize, type PhotoTransform } from '@/lib/transform';

export function drawFrame(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  slots: FrameSlots,
  logo: HTMLImageElement | HTMLCanvasElement | null,
  scale: number,
  flattenTransparency = false,
  transform: PhotoTransform = DEFAULT_TRANSFORM,
): FrameLayout {
  // 레이아웃은 변환된(회전 후) 사진 크기 기준 — 띠는 변환된 사진 아래에 붙는다
  const photo = transformedSize(image.naturalWidth, image.naturalHeight, transform);
  const base = calculateLayout(photo.width, photo.height);
  ctx.save();
  ctx.font = `600 ${base.fontSize}px ${FRAME_FONT}`;
  const topRightWidth = ctx.measureText(slots.topRight).width;
  ctx.font = `400 ${base.lowerFontSize}px ${FRAME_FONT}`;
  const bottomRightWidth = ctx.measureText(slots.bottomRight).width;
  const layout = calculateLayout(photo.width, photo.height, { topRightWidth, bottomRightWidth });
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, layout.width, layout.height);
  if (flattenTransparency) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, layout.width, layout.height);
  }
  if (isDefaultTransform(transform)) ctx.drawImage(image, 0, 0, layout.width, layout.photoHeight);
  else {
    // 화면 기준 좌우 반전 → 회전 순으로 지정한다. canvas 변환은 나중에 지정한 것이 그림에 먼저 적용되므로,
    // 결과는 "회전 후 화면 기준 반전"(transform.ts 정의)이다.
    // 원본 해상도 출력에 보간이 끼지 않도록 삼각함수 대신 0/±1과 정수 이동만 쓰는 행렬을 직접 넣는다.
    const w = image.naturalWidth; const h = image.naturalHeight;
    ctx.save();
    if (transform.flipX) ctx.transform(-1, 0, 0, 1, layout.width, 0);
    // 시계 방향 회전: 90° (x,y)→(h-y, x), 180° →(w-x, h-y), 270° →(y, w-x)
    if (transform.rotate === 90) ctx.transform(0, 1, -1, 0, h, 0);
    else if (transform.rotate === 180) ctx.transform(-1, 0, 0, -1, w, h);
    else if (transform.rotate === 270) ctx.transform(0, -1, 1, 0, 0, w);
    ctx.drawImage(image, 0, 0, w, h);
    ctx.restore();
  }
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
