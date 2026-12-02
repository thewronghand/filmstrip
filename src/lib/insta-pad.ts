// 인스타용 여백 내보내기: 완성본 바깥에 흰색·검은색 여백을 붙여 인스타 허용 비율로 맞춘다(원본 픽셀은 줄이지 않는다).
import { ALBUM_JPEG_QUALITY, canvasJpeg } from '@/lib/album';
import { zipFilename } from '@/lib/batch-export';
import { currentExportPlatform, type ExportPlatform } from '@/lib/export-platform';

export type InstaRatio = '1:1' | '4:5' | '3:4' | '1.91:1';
export type InstaPadColor = 'white' | 'black';
export interface InstaSettings { ratio: InstaRatio; color: InstaPadColor }

/** 가로:세로 정수 비와 파일명 접미사 */
export const INSTA_RATIOS: readonly { value: InstaRatio; width: number; height: number; tag: string }[] = [
  { value: '1:1', width: 1, height: 1, tag: '1x1' },
  { value: '4:5', width: 4, height: 5, tag: '4x5' },
  { value: '3:4', width: 3, height: 4, tag: '3x4' },
  { value: '1.91:1', width: 191, height: 100, tag: '191x100' },
];
// 출력 이미지 색이라 순수값을 쓴다(앱 화면 테마 규칙과 별개)
export const INSTA_PAD_COLORS: Record<InstaPadColor, string> = { white: '#ffffff', black: '#000000' };
export const DEFAULT_INSTA_SETTINGS: InstaSettings = { ratio: '1:1', color: 'white' };
/** 캔버스 한도 — 넘으면 그 장만 비율 유지 축소 */
export interface InstaPixelLimit { maxPixels: number; maxSide: number }
/** iOS Safari 캔버스 면적 한도 */
export const IOS_PIXEL_LIMIT: InstaPixelLimit = { maxPixels: 16_777_216, maxSide: Number.POSITIVE_INFINITY };
/** 데스크톱·Android(Chrome 기준): 한 변 32767px, 면적 268,435,456px */
export const CHROME_PIXEL_LIMIT: InstaPixelLimit = { maxPixels: 268_435_456, maxSide: 32_767 };
export function instaPixelLimit(platform: ExportPlatform): InstaPixelLimit {
  return platform === 'ios' ? IOS_PIXEL_LIMIT : CHROME_PIXEL_LIMIT;
}

function ratioSpec(ratio: InstaRatio) {
  return INSTA_RATIOS.find((item) => item.value === ratio) ?? INSTA_RATIOS[0];
}

export interface InstaPadLayout {
  canvasWidth: number; canvasHeight: number;
  /** 원본을 그릴 위치·크기(축소되지 않았으면 원본 크기 그대로) */
  x: number; y: number; drawWidth: number; drawHeight: number;
  scaled: boolean;
}

/** 모자란 축만 키워 목표 비율을 맞추고 원본은 가운데에 둔다. 이미 그 비율이면(반올림 1px 이내) 여백 없음. */
export function instaPadLayout(width: number, height: number, ratio: InstaRatio, limit: InstaPixelLimit): InstaPadLayout {
  const { maxPixels, maxSide } = limit;
  const spec = ratioSpec(ratio);
  let canvasWidth = width;
  let canvasHeight = height;
  // 정수 곱으로 비교해 부동소수 오차를 피한다
  const wider = width * spec.height > height * spec.width;
  if (wider) {
    const needed = Math.round(width * spec.height / spec.width);
    if (needed - height > 1) canvasHeight = needed;
  } else {
    const needed = Math.round(height * spec.width / spec.height);
    if (needed - width > 1) canvasWidth = needed;
  }
  let drawWidth = width;
  let drawHeight = height;
  let scaled = false;
  if (canvasWidth * canvasHeight > maxPixels || canvasWidth > maxSide || canvasHeight > maxSide) {
    const scale = Math.min(Math.sqrt(maxPixels / (canvasWidth * canvasHeight)), maxSide / canvasWidth, maxSide / canvasHeight);
    // 부동소수 오차로 1px 덜 잘리지 않게 조금 올려 내린 뒤, 한도를 넘으면 긴 축부터 1px씩 줄인다
    canvasWidth = Math.max(1, Math.min(maxSide, Math.floor(canvasWidth * scale + 1e-6)));
    canvasHeight = Math.max(1, Math.min(maxSide, Math.floor(canvasHeight * scale + 1e-6)));
    while (canvasWidth * canvasHeight > maxPixels) {
      if (canvasWidth >= canvasHeight) canvasWidth--; else canvasHeight--;
    }
    drawWidth = Math.min(canvasWidth, Math.max(1, Math.round(width * scale)));
    drawHeight = Math.min(canvasHeight, Math.max(1, Math.round(height * scale)));
    scaled = true;
  }
  return { canvasWidth, canvasHeight, x: Math.floor((canvasWidth - drawWidth) / 2), y: Math.floor((canvasHeight - drawHeight) / 2), drawWidth, drawHeight, scaled };
}

/** 결과 크기 한 줄(예: `6000 × 6000`) */
export function instaSizeText(width: number, height: number): string {
  return `${width} × ${height}`;
}

/** 확장자 앞에 `_ig_<비율>` 접미사를 붙인다. */
export function instaFilename(name: string, ratio: InstaRatio): string {
  const suffix = `_ig_${ratioSpec(ratio).tag}`;
  const match = /\.[^.]+$/.exec(name);
  return match ? `${name.slice(0, match.index)}${suffix}${match[0]}` : `${name}${suffix}`;
}

export interface InstaPadResult {
  blob: Blob;
  /** 실제 내보낼(원본 기준) 크기 — 미리보기로 줄여 그려도 이 값은 원본 기준이다 */
  width: number; height: number;
  scaled: boolean;
}
export interface InstaRenderOptions {
  limit?: InstaPixelLimit;
  /** 미리보기용: 출력 긴 변을 이 값 이하로 줄여 그린다(배치는 원본 기준 계산을 그대로 축소) */
  outputMaxSide?: number;
  signal?: AbortSignal;
}
/** 미리보기 출력 긴 변 */
export const INSTA_PREVIEW_MAX_SIDE = 1600;

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('취소되었습니다.', 'AbortError');
}

/** JPEG 헤더(SOF)에서 가로·세로를 읽는다. 디코드 없이 크기만 필요할 때 쓴다. 못 읽으면 null. */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) { i++; continue; }
    const marker = bytes[i + 1];
    // 채움 바이트·길이 없는 마커는 건너뛴다
    if (marker === 0xff) { i++; continue; }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    const length = (bytes[i + 2] << 8) | bytes[i + 3];
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) {
      const height = (bytes[i + 5] << 8) | bytes[i + 6];
      const width = (bytes[i + 7] << 8) | bytes[i + 8];
      return width && height ? { width, height } : null;
    }
    if (marker === 0xd9 || marker === 0xda || length < 2) return null;
    i += 2 + length;
  }
  return null;
}

async function readJpegSize(source: Blob): Promise<{ width: number; height: number } | null> {
  try { return jpegSize(new Uint8Array(await source.slice(0, 256 * 1024).arrayBuffer())); }
  catch { return null; }
}

/**
 * 완성본 JPEG에 여백을 붙여 같은 품질의 JPEG로 만든다. 비트맵·캔버스는 끝나면 정리한다.
 * outputMaxSide가 있으면(미리보기) 디코드 단계부터 줄이고, 배치는 원본 기준 instaPadLayout을 같은 배율로 줄여 그린다.
 */
export async function renderInstaPad(source: Blob, settings: InstaSettings, options: InstaRenderOptions = {}): Promise<InstaPadResult> {
  const { limit = instaPixelLimit(currentExportPlatform()), outputMaxSide, signal } = options;
  throwIfAborted(signal);
  let bitmap: ImageBitmap | null = null;
  const canvas = document.createElement('canvas');
  try {
    // 미리보기면 헤더에서 원본 크기를 읽어 줄인 크기로 디코드한다(지원 안 되면 일반 디코드)
    const known = outputMaxSide ? await readJpegSize(source) : null;
    throwIfAborted(signal);
    if (known && outputMaxSide) {
      const full = instaPadLayout(known.width, known.height, settings.ratio, limit);
      const ratio = Math.min(1, outputMaxSide / Math.max(full.canvasWidth, full.canvasHeight));
      const resizeWidth = Math.max(1, Math.round(full.drawWidth * ratio));
      const resizeHeight = Math.max(1, Math.round(full.drawHeight * ratio));
      try { bitmap = await createImageBitmap(source, { resizeWidth, resizeHeight, resizeQuality: 'high' }); }
      catch { bitmap = null; }
    }
    if (!bitmap) { throwIfAborted(signal); bitmap = await createImageBitmap(source); }
    throwIfAborted(signal);
    const width = known?.width ?? bitmap.width;
    const height = known?.height ?? bitmap.height;
    if (!width || !height) throw new Error('사진을 읽을 수 없습니다.');
    const layout = instaPadLayout(width, height, settings.ratio, limit);
    const ratio = outputMaxSide ? Math.min(1, outputMaxSide / Math.max(layout.canvasWidth, layout.canvasHeight)) : 1;
    const out = (value: number) => ratio === 1 ? value : Math.max(1, Math.round(value * ratio));
    canvas.width = out(layout.canvasWidth); canvas.height = out(layout.canvasHeight);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('이미지를 만들지 못했습니다.');
    context.fillStyle = INSTA_PAD_COLORS[settings.color];
    context.fillRect(0, 0, canvas.width, canvas.height);
    if (layout.scaled || ratio < 1) context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, ratio === 1 ? layout.x : Math.round(layout.x * ratio), ratio === 1 ? layout.y : Math.round(layout.y * ratio), out(layout.drawWidth), out(layout.drawHeight));
    throwIfAborted(signal);
    const blob = await canvasJpeg(canvas, ALBUM_JPEG_QUALITY);
    return { blob, width: layout.canvasWidth, height: layout.canvasHeight, scaled: layout.scaled };
  } finally {
    bitmap?.close();
    canvas.width = 1; canvas.height = 1;
  }
}

/** 렌더를 한 번에 하나만 돌린다(미리보기·내보내기 공용). 들어온 순서대로 실행한다. */
export function createRenderLock() {
  let tail: Promise<unknown> = Promise.resolve();
  return function run<T>(task: () => Promise<T>): Promise<T> {
    const result = tail.then(task, task);
    tail = result.then(() => undefined, () => undefined);
    return result;
  };
}

/** 인스타용 ZIP 이름 — 기존 일괄 ZIP(`filmstrip-…`)과 구분한다. */
export function instaZipFilename(date = new Date()): string {
  return zipFilename(date).replace(/^filmstrip-/, 'filmstrip-ig-');
}

/** 하단 버튼 문구: 공유는 '공유'(두 번째 묶음부터 '다음 n장 공유'), 다운로드는 데스크톱 '내보내기'·폰 '저장'. */
export function instaActionLabel(platform: ExportPlatform, action: 'download' | 'share', nextCount = 0): string {
  if (action === 'share') return nextCount > 0 ? `다음 ${nextCount}장 공유` : '공유';
  return platform === 'desktop' ? '내보내기' : '저장';
}

export interface InstaEntry { id: string; name: string }
/** 여러 장을 차례로 만든다. 실패한 장은 빼고 세며, 취소(abort)면 그대로 던진다. */
export async function collectInstaFiles(entries: readonly InstaEntry[], make: (entry: InstaEntry) => Promise<Blob>, signal?: AbortSignal, onProgress?: (done: number) => void): Promise<{ ids: string[]; files: File[]; failed: number }> {
  const ids: string[] = [];
  const files: File[] = [];
  let failed = 0;
  for (const [index, entry] of entries.entries()) {
    try {
      const blob = await make(entry);
      if (signal?.aborted) throw new DOMException('취소되었습니다.', 'AbortError');
      ids.push(entry.id);
      files.push(new File([blob], entry.name, { type: 'image/jpeg' }));
    } catch (failure) {
      if (signal?.aborted) throw failure;
      failed++;
    }
    onProgress?.(index + 1);
  }
  return { ids, files, failed };
}

export function instaFailureNotice(failed: number): string | null {
  return failed > 0 ? `${failed}장은 만들지 못해 뺐습니다.` : null;
}

const STORAGE_KEY = 'filmstrip.instaPad';

export function readInstaSettings(): InstaSettings {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (value && typeof value === 'object' && 'ratio' in value && 'color' in value) {
      const ratio = INSTA_RATIOS.find((item) => item.value === value.ratio)?.value;
      const color = value.color === 'white' || value.color === 'black' ? value.color : null;
      if (ratio && color) return { ratio, color };
    }
  } catch { /* 저장소를 쓸 수 없거나 값이 잘못되면 기본값을 사용한다. */ }
  return { ...DEFAULT_INSTA_SETTINGS };
}

export function writeInstaSettings(settings: InstaSettings): void {
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); }
  catch { /* 저장소를 쓸 수 없어도 이번 선택은 유지한다. */ }
}
