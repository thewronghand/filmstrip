import { GLOW_WIDTH, glowFromPixels, type Glow } from '@/lib/glow';

// 브라우저 전용 — 이미 그려진 이미지(완성본 캔버스·썸네일·흐린 미리보기)를 48px 폭으로 줄여 색 번짐을 계산한다.

/** 캔버스가 tainted(교차 출처)거나 크기가 잘못되면 null. 시안처럼 기본 보간으로 줄인다. */
export function glowFromImage(source: CanvasImageSource, width: number, height: number, canvas = document.createElement('canvas')): Glow | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  try {
    canvas.width = GLOW_WIDTH;
    canvas.height = Math.max(1, Math.round(GLOW_WIDTH * height / width));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    return glowFromPixels(data, canvas.width, canvas.height, height / width);
  } catch {
    // 교차 출처 이미지는 보일 수는 있어도 픽셀을 읽을 수 없다
    return null;
  } finally {
    canvas.width = 1; canvas.height = 1;
  }
}

/** 대체값 캐시 상한(사진 수). 넘으면 가장 오래 넣은 것부터 버린다. */
export const PLACEHOLDER_GLOW_CACHE_LIMIT = 200;
const placeholderGlows = new Map<string, { placeholder: string; glow: Promise<Glow | null> }>();

/**
 * glow가 없는 사진(백필 전)의 대체값 — 흐린 미리보기(data URL)를 디코드해 같은 함수로 대략값을 낸다.
 * 사진 id로 캐시한다(미리보기가 바뀌면 다시 계산). 큰 data URL 문자열을 키로 두지 않고, 개수 상한을 둔다.
 */
export function glowFromPlaceholder(id: string, placeholder: string): Promise<Glow | null> {
  const cached = placeholderGlows.get(id);
  if (cached && cached.placeholder === placeholder) return cached.glow;
  const glow = (async () => {
    if (!placeholder.startsWith('data:image/jpeg;base64,') || typeof Image === 'undefined') return null;
    const image = new Image();
    image.src = placeholder;
    try {
      if (typeof image.decode === 'function') await image.decode();
      else await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('decode')); });
    } catch { return null; }
    return glowFromImage(image, image.naturalWidth, image.naturalHeight);
  })();
  placeholderGlows.delete(id);
  placeholderGlows.set(id, { placeholder, glow });
  while (placeholderGlows.size > PLACEHOLDER_GLOW_CACHE_LIMIT) placeholderGlows.delete(placeholderGlows.keys().next().value as string);
  return glow;
}

/** 브라우저가 한가할 때(없으면 다음 프레임 뒤, 그것도 없으면 다음 틱) 실행한다. 돌려준 함수로 시작 전이면 취소. */
export function whenIdle(run: () => void): () => void {
  if (typeof globalThis.requestIdleCallback === 'function') {
    const handle = globalThis.requestIdleCallback(run, { timeout: 1000 });
    return () => globalThis.cancelIdleCallback(handle);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (typeof globalThis.requestAnimationFrame === 'function') {
    const frame = globalThis.requestAnimationFrame(() => { timer = setTimeout(run, 0); });
    return () => { globalThis.cancelAnimationFrame(frame); if (timer !== undefined) clearTimeout(timer); };
  }
  timer = setTimeout(run, 0);
  return () => clearTimeout(timer);
}
