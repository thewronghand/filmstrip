/**
 * 사진 방향 변환. 원본 픽셀은 건드리지 않고 그릴 때만 적용한다.
 *
 * 적용 순서(정의): 원본을 먼저 시계 방향으로 `rotate`도 돌리고, 그 결과를 **화면 기준으로** 좌우 반전한다.
 * 버튼은 "화면에서 본 대로" 동작한다 — 반전된 상태에서 '오른쪽 회전'을 누르면 화면의 그림이 시계 방향으로 돈다.
 * 그래서 반전 상태에서는 회전 방향을 거꾸로 저장값에 더한다(반전 F와 회전 R은 F·R(a) = R(-a)·F).
 * 이렇게 하면 같은 화면 결과는 누른 순서와 무관하게 항상 같은 (rotate, flipX) 값 하나로 정해진다.
 */
export type PhotoRotation = 0 | 90 | 180 | 270;
export interface PhotoTransform { rotate: PhotoRotation; flipX: boolean }

export const DEFAULT_TRANSFORM: PhotoTransform = { rotate: 0, flipX: false };

function normalizeRotation(value: number): PhotoRotation {
  return (((value % 360) + 360) % 360) as PhotoRotation;
}

export function isDefaultTransform(transform: PhotoTransform | undefined): boolean {
  return !transform || (transform.rotate === 0 && !transform.flipX);
}

/** 화면에서 본 그림을 시계 반대 방향으로 90° 돌린다. */
export function rotateLeft(transform: PhotoTransform): PhotoTransform {
  return { ...transform, rotate: normalizeRotation(transform.rotate + (transform.flipX ? 90 : -90)) };
}

/** 화면에서 본 그림을 시계 방향으로 90° 돌린다. */
export function rotateRight(transform: PhotoTransform): PhotoTransform {
  return { ...transform, rotate: normalizeRotation(transform.rotate + (transform.flipX ? -90 : 90)) };
}

/** 화면에서 본 그림을 좌우로 뒤집는다(회전 값은 그대로). */
export function toggleFlipX(transform: PhotoTransform): PhotoTransform {
  return { ...transform, flipX: !transform.flipX };
}

/** 변환 후 사진 크기 — 90°/270°면 가로세로가 바뀐다. */
export function transformedSize(width: number, height: number, transform: PhotoTransform = DEFAULT_TRANSFORM): { width: number; height: number } {
  return transform.rotate === 90 || transform.rotate === 270 ? { width: height, height: width } : { width, height };
}

/** 저장값 등 알 수 없는 값을 변환으로 읽는다. 허용 값이 아니면 기본값. */
export function parsePhotoTransform(value: unknown): PhotoTransform {
  if (!value || typeof value !== 'object') return DEFAULT_TRANSFORM;
  const { rotate, flipX } = value as { rotate?: unknown; flipX?: unknown };
  if ((rotate !== 0 && rotate !== 90 && rotate !== 180 && rotate !== 270) || typeof flipX !== 'boolean') return DEFAULT_TRANSFORM;
  return { rotate, flipX };
}

/** 사진 목록에서 한 장의 변환만 바꾼다(다른 장은 그대로). */
export function changePhotoTransform<T extends { id: string; transform?: PhotoTransform }>(photos: readonly T[], id: string, change: (transform: PhotoTransform) => PhotoTransform): T[] {
  return photos.map((photo) => photo.id === id ? { ...photo, transform: change(photo.transform ?? DEFAULT_TRANSFORM) } : photo);
}

/** 스냅숏 비교용 문자열 키. */
export function transformKey(transform: PhotoTransform | undefined): string {
  const parsed = parsePhotoTransform(transform);
  return `${parsed.rotate}:${parsed.flipX ? 1 : 0}`;
}

/** 원본 이미지 요소에 같은 변환을 CSS로 입힐 때(썸네일 등). 기본값이면 undefined. */
export function transformCss(transform: PhotoTransform | undefined): string | undefined {
  if (isDefaultTransform(transform) || !transform) return undefined;
  return `${transform.flipX ? 'scaleX(-1) ' : ''}rotate(${transform.rotate}deg)`;
}
