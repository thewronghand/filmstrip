export interface LayoutPhoto { id: string; width: number; height: number }
export interface LayoutBox { id: string; left: number; top: number; width: number; height: number }
export interface PhotoLayout { width: number; height: number; boxes: LayoutBox[] }

export function assertPhotos(photos: LayoutPhoto[]): void {
  if (photos.some(({ width, height }) => !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)) {
    throw new Error('사진의 크기가 올바르지 않습니다.');
  }
}
