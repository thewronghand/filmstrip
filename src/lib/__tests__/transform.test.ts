import { describe, expect, it } from 'vitest';
import { DEFAULT_TRANSFORM, parsePhotoTransform, rotateLeft, rotateRight, toggleFlipX, transformCss, transformKey, transformedSize, type PhotoTransform } from '@/lib/transform';

describe('photo transform', () => {
  it('rotates in 90° steps and wraps around', () => {
    expect(rotateRight(DEFAULT_TRANSFORM)).toEqual({ rotate: 90, flipX: false });
    expect(rotateLeft(DEFAULT_TRANSFORM)).toEqual({ rotate: 270, flipX: false });
    let value: PhotoTransform = DEFAULT_TRANSFORM;
    for (let i = 0; i < 4; i += 1) value = rotateRight(value);
    expect(value).toEqual(DEFAULT_TRANSFORM);
    expect(rotateLeft(rotateRight({ rotate: 180, flipX: false }))).toEqual({ rotate: 180, flipX: false });
  });

  it('rotates as seen on screen when flipped, so press order does not matter', () => {
    // 반전 후 오른쪽 회전 == 왼쪽 회전 후 반전 (화면 기준으로 같은 그림)
    expect(rotateRight(toggleFlipX(DEFAULT_TRANSFORM))).toEqual(toggleFlipX(rotateLeft(DEFAULT_TRANSFORM)));
    expect(rotateRight({ rotate: 0, flipX: true })).toEqual({ rotate: 270, flipX: true });
    expect(rotateLeft({ rotate: 0, flipX: true })).toEqual({ rotate: 90, flipX: true });
    expect(toggleFlipX({ rotate: 90, flipX: false })).toEqual({ rotate: 90, flipX: true });
  });

  it('swaps width and height for quarter turns only', () => {
    expect(transformedSize(6000, 4000)).toEqual({ width: 6000, height: 4000 });
    expect(transformedSize(6000, 4000, { rotate: 90, flipX: false })).toEqual({ width: 4000, height: 6000 });
    expect(transformedSize(6000, 4000, { rotate: 180, flipX: true })).toEqual({ width: 6000, height: 4000 });
    expect(transformedSize(6000, 4000, { rotate: 270, flipX: true })).toEqual({ width: 4000, height: 6000 });
  });

  it('parses unknown values to the default', () => {
    expect(parsePhotoTransform({ rotate: 90, flipX: true })).toEqual({ rotate: 90, flipX: true });
    for (const value of [undefined, null, 'x', 90, {}, { rotate: 45, flipX: false }, { rotate: 90 }, { rotate: '90', flipX: false }, { rotate: 90, flipX: 'yes' }]) {
      expect(parsePhotoTransform(value)).toEqual(DEFAULT_TRANSFORM);
    }
    expect(transformKey(undefined)).toBe(transformKey(DEFAULT_TRANSFORM));
    expect(transformKey({ rotate: 90, flipX: false })).not.toBe(transformKey({ rotate: 90, flipX: true }));
  });

  it('builds a CSS transform that matches the canvas order', () => {
    expect(transformCss(undefined)).toBeUndefined();
    expect(transformCss(DEFAULT_TRANSFORM)).toBeUndefined();
    expect(transformCss({ rotate: 90, flipX: true })).toBe('scaleX(-1) rotate(90deg)');
  });
});
