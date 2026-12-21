import { FRAME_FONT } from '@/lib/font';
import { calculateLayout, STRIP_RATIOS, type FrameLayout, type MeasureText } from '@/lib/layout';
import type { FrameSlots } from '@/lib/slots';
import { DEFAULT_TRANSFORM, isDefaultTransform, transformedSize, type PhotoTransform } from '@/lib/transform';

export type LogoImage = HTMLImageElement | HTMLCanvasElement;
/** 로고 ID → 불러온 로고 이미지. 로고 칸이 둘이면 둘 다 담는다. */
export type LogoImages = ReadonlyMap<string, LogoImage>;
export const NO_LOGO_IMAGES: LogoImages = new Map();
/** 로고 둘을 붙여 그릴 때 두 로고 사이 간격(띠 높이 비율) */
const LOGO_PAIR_SPACING = 0.2;

// 맞춤 계산용 측정은 기준 띠 높이(1000) 글꼴로 재고 띠 높이 1 단위로 나눈다 — 해상도가 달라도 같은 비율이면 같은 결과
const MEASURE_STRIP = 1000;
function measurer(ctx: CanvasRenderingContext2D): MeasureText {
  return (text, kind) => {
    if (!text) return 0;
    ctx.font = kind === 'upper' ? `600 ${MEASURE_STRIP * STRIP_RATIOS.upperFont}px ${FRAME_FONT}` : `400 ${MEASURE_STRIP * STRIP_RATIOS.lowerFont}px ${FRAME_FONT}`;
    return ctx.measureText(text).width / MEASURE_STRIP;
  };
}

/** 같은 canvas 측정으로 띠 배치(맞춤 결과 포함)를 계산한다. 그리지 않는다. */
export function measureFrameLayout(ctx: CanvasRenderingContext2D, width: number, height: number, slots: FrameSlots): FrameLayout {
  ctx.save();
  try { return calculateLayout(width, height, slots, measurer(ctx)); } finally { ctx.restore(); }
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
  const layout = measureFrameLayout(ctx, photo.width, photo.height, slots);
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
  const logoFont = `700 ${layout.fontSize * 1.12}px ${FRAME_FONT}`;
  // 그릴 로고마다 실제 내용 폭(이미지는 칸에 맞춘 폭, 글자는 측정 폭)을 잰다
  const drawn = regions.logos.flatMap((region) => {
    const slot = slots[region.key];
    if (region.empty || !slot) return [];
    const area = region.rect;
    const logo = slot.kind === 'image' ? logos.get(slot.logoId) : undefined;
    if (slot.kind === 'image' && logo && logo.width && logo.height) {
      const ratio = Math.min(area.width / logo.width, layout.logoHeight / logo.height);
      const width = logo.width * ratio;
      const height = logo.height * ratio;
      return [{ area, width, draw: (x: number) => ctx.drawImage(logo, x, centerY - height / 2, width, height) }];
    }
    // 빈 글자는 그리지 않는 칸으로 친다(남은 로고 하나는 자기 칸 가운데)
    if (slot.kind === 'text' && slot.text.trim()) {
      ctx.font = logoFont;
      const width = Math.min(area.width, ctx.measureText(slot.text).width);
      return [{ area, width, draw: (x: number) => {
        ctx.fillStyle = '#242424';
        ctx.font = logoFont;
        ctx.fillText(slot.text, x, centerY, area.width);
      } }];
    }
    return [];
  });
  if (drawn.length === 2) {
    // 로고 둘은 두 칸을 합친 자리 가운데에 간격 하나만 두고 붙여 그린다
    const [first, second] = drawn;
    const spacing = layout.stripHeight * LOGO_PAIR_SPACING;
    const center = (first.area.x + second.area.x + second.area.width) / 2;
    const start = center - (first.width + spacing + second.width) / 2;
    first.draw(start);
    second.draw(start + first.width + spacing);
  } else for (const item of drawn) item.draw(item.area.x + (item.area.width - item.width) / 2);
  ctx.restore();
  return layout;
}
