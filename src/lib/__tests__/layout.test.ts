import { describe, expect, it } from 'vitest';
import { calculateLayout } from '@/lib/layout';

describe('frame layout', () => {
  it('keeps original width and adds a shorter strip proportional to the short side', () => {
    const result = calculateLayout(6000, 4000);
    expect(result.width).toBe(6000);
    expect(result.photoHeight).toBe(4000);
    expect(result.stripHeight).toBe(420);
    expect(result.height).toBe(4420);
    expect(result.fontSize).toBeCloseTo(100.8);
    expect(result.margin).toBeCloseTo(189);
  });
  it('scales dimensions and regions uniformly with image size', () => {
    const large = calculateLayout(6000, 4000, { topRightWidth: 1200, bottomRightWidth: 1000 });
    const small = calculateLayout(1500, 1000, { topRightWidth: 300, bottomRightWidth: 250 });
    expect(large.stripHeight).toBe(small.stripHeight * 4);
    expect(large.fontSize).toBe(small.fontSize * 4);
    expect(large.margin).toBe(small.margin * 4);
    expect(large.logoHeight).toBe(small.logoHeight * 4);
    expect(large.regions.topRight.x).toBe(small.regions.topRight.x * 4);
  });
  it('keeps left text, logo, divider, and right text separate even for long text', () => {
    for (const [width, height] of [[6000, 4000], [1000, 1500]]) {
      const layout = calculateLayout(width, height, { topRightWidth: 100000, bottomRightWidth: 100000 });
      const { topLeft, logo, topRight, bottomRight } = layout.regions;
      expect(topLeft.x + topLeft.width).toBeLessThan(logo.x);
      expect(logo.x + logo.width).toBeLessThan(layout.dividerX);
      expect(layout.dividerX).toBeLessThan(topRight.x);
      expect(topRight.x).toBe(bottomRight.x);
      expect(topRight.x + topRight.width).toBeCloseTo(width - layout.margin);
    }
  });
  it('aligns even short right-hand text to the right margin', () => {
    const layout = calculateLayout(6000, 4000, { topRightWidth: 80, bottomRightWidth: 50 });
    expect(layout.regions.topRight.width).toBe(80);
    expect(layout.regions.topRight.x + 80).toBeCloseTo(layout.width - layout.margin);
  });
  it('uses the short side for portraits and rejects invalid sizes', () => {
    expect(calculateLayout(1000, 1500).stripHeight).toBe(105);
    expect(() => calculateLayout(0, 1000)).toThrow();
    expect(() => calculateLayout(Number.NaN, 1000)).toThrow();
  });
});
