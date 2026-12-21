import { FRAME_FONT } from '@/lib/font';
import { calculateLayout, STRIP_RATIOS, type FrameLayout, type MeasureLogo, type MeasureText } from '@/lib/layout';
import type { FrameSlots } from '@/lib/slots';
import { DEFAULT_TRANSFORM, isDefaultTransform, transformedSize, type PhotoTransform } from '@/lib/transform';

export type LogoImage = HTMLImageElement | HTMLCanvasElement;
/** 로고 ID → 불러온 로고 이미지. 로고 칸이 둘이면 둘 다 담는다. */
export type LogoImages = ReadonlyMap<string, LogoImage>;
export const NO_LOGO_IMAGES: LogoImages = new Map();

// 맞춤 계산용 측정은 기준 띠 높이(1000) 글꼴로 재고 띠 높이 1 단위로 나눈다 — 해상도가 달라도 같은 비율이면 같은 결과
const MEASURE_STRIP = 1000;
function measurer(ctx: CanvasRenderingContext2D): MeasureText {
  return (text, kind) => {
    if (!text) return 0;
    ctx.font = kind === 'upper' ? `600 ${MEASURE_STRIP * STRIP_RATIOS.upperFont}px ${FRAME_FONT}` : `400 ${MEASURE_STRIP * STRIP_RATIOS.lowerFont}px ${FRAME_FONT}`;
    return ctx.measureText(text).width / MEASURE_STRIP;
  };
}

function logoMeasurer(ctx: CanvasRenderingContext2D, slots: FrameSlots, logos: LogoImages): MeasureLogo {
  const { logoWidth, logoHeight, logoFont } = STRIP_RATIOS;
  return (key) => {
    const slot = slots[key];
    if (slot?.kind === 'image') {
      const logo = logos.get(slot.logoId);
      return logo && logo.width && logo.height ? Math.min(logoWidth, logoHeight * logo.width / logo.height) : logoWidth;
    }
    if (slot?.kind === 'text' && slot.text.trim()) {
      ctx.font = `700 ${MEASURE_STRIP * logoFont}px ${FRAME_FONT}`;
      return Math.min(logoWidth, ctx.measureText(slot.text).width / MEASURE_STRIP);
    }
    return logoWidth;
  };
}

/** 같은 canvas 측정으로 띠 배치(맞춤 결과 포함)를 계산한다. 그리지 않는다. 로고 칸 폭은 불러온 로고 이미지로 잰다. */
export function measureFrameLayout(ctx: CanvasRenderingContext2D, width: number, height: number, slots: FrameSlots, logos: LogoImages = NO_LOGO_IMAGES): FrameLayout {
  ctx.save();
  try { return calculateLayout(width, height, slots, measurer(ctx), logoMeasurer(ctx, slots, logos)); } finally { ctx.restore(); }
}

/**
 * 사진 없이 크기만 있는 회색 판 — 띠 디자인 확인 화면용. 실제 사진 크기(짧은 변 4000)로 배치를 계산하고
 * scale로 줄여 그린다(큰 canvas를 만들지 않으려고 이미지 대신 색으로 채운다).
 */
export interface BlankPhoto { kind: 'blank'; width: number; height: number; color: string }
export type FrameImage = HTMLImageElement | BlankPhoto;
function naturalSize(image: FrameImage): { width: number; height: number } {
  return 'kind' in image ? { width: image.width, height: image.height } : { width: image.naturalWidth, height: image.naturalHeight };
}

export function drawFrame(
  ctx: CanvasRenderingContext2D,
  image: FrameImage,
  slots: FrameSlots,
  logos: LogoImages,
  scale: number,
  flattenTransparency = false,
  transform: PhotoTransform = DEFAULT_TRANSFORM,
): FrameLayout {
  // 레이아웃은 변환된(회전 후) 사진 크기 기준 — 띠는 변환된 사진 아래에 붙는다
  const source = naturalSize(image);
  const photo = transformedSize(source.width, source.height, transform);
  const layout = measureFrameLayout(ctx, photo.width, photo.height, slots, logos);
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, layout.width, layout.height);
  if (flattenTransparency) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, layout.width, layout.height);
  }
  if ('kind' in image) { ctx.fillStyle = image.color; ctx.fillRect(0, 0, layout.width, layout.photoHeight); }
  else if (isDefaultTransform(transform)) ctx.drawImage(image, 0, 0, layout.width, layout.photoHeight);
  else {
    // 화면 기준 좌우 반전 → 회전 순으로 지정한다. canvas 변환은 나중에 지정한 것이 그림에 먼저 적용되므로,
    // 결과는 "회전 후 화면 기준 반전"(transform.ts 정의)이다.
    // 원본 해상도 출력에 보간이 끼지 않도록 삼각함수 대신 0/±1과 정수 이동만 쓰는 행렬을 직접 넣는다.
    const w = source.width; const h = source.height;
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
  const { regions, texts } = layout;
  ctx.fillText(texts.topLeft, regions.topLeft.x, layout.upperY, regions.topLeft.width);
  ctx.fillText(texts.topRight, regions.topRight.x, layout.upperY, regions.topRight.width);
  ctx.fillStyle = '#777777';
  ctx.font = `400 ${layout.lowerFontSize}px ${FRAME_FONT}`;
  ctx.fillText(texts.bottomLeft, regions.bottomLeft.x, layout.lowerY, regions.bottomLeft.width);
  ctx.fillText(texts.bottomRight, regions.bottomRight.x, layout.lowerY, regions.bottomRight.width);
  ctx.strokeStyle = '#c8c8c8';
  ctx.lineWidth = Math.max(1, layout.stripHeight * 0.006);
  for (const x of layout.dividers) {
    ctx.beginPath();
    ctx.moveTo(x, layout.dividerTop);
    ctx.lineTo(x, layout.dividerTop + layout.dividerHeight);
    ctx.stroke();
  }
  const centerY = layout.photoHeight + layout.stripHeight / 2;
  for (const region of regions.logos) {
    const slot = slots[region.key];
    if (region.empty || !slot) continue;
    const area = region.rect;
    const centerX = area.x + area.width / 2;
    const logo = slot.kind === 'image' ? logos.get(slot.logoId) : undefined;
    if (slot.kind === 'image' && logo && logo.width && logo.height) {
      const ratio = Math.min(area.width / logo.width, layout.logoHeight / logo.height);
      const w = logo.width * ratio;
      const h = logo.height * ratio;
      ctx.drawImage(logo, centerX - w / 2, centerY - h / 2, w, h);
    } else if (slot.kind === 'text') {
      ctx.fillStyle = '#242424';
      ctx.font = `700 ${layout.stripHeight * STRIP_RATIOS.logoFont}px ${FRAME_FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(slot.text, centerX, centerY, area.width);
      ctx.textAlign = 'left';
    }
  }
  ctx.restore();
  return layout;
}
