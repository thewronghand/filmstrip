import { describe, expect, it } from 'vitest';
import { classifySwipe, easeInOutCubic, settleTarget, stepCover } from '@/lib/cover-nav';

describe('stepCover', () => {
  it('끝에서 처음으로, 처음에서 끝으로 돈다', () => {
    expect(stepCover(2, 3, 1)).toBe(0);
    expect(stepCover(0, 3, -1)).toBe(2);
    expect(stepCover(1, 3, 1)).toBe(2);
  });
  it('커버가 없으면 0', () => { expect(stepCover(0, 0, 1)).toBe(0); });
});

describe('classifySwipe', () => {
  it('기준 거리 미만은 판정하지 않는다', () => { expect(classifySwipe(20, -30)).toBeNull(); });
  it('더 많이 움직인 축으로 정한다', () => {
    expect(classifySwipe(-80, 30)).toBe('left');
    expect(classifySwipe(80, -30)).toBe('right');
    expect(classifySwipe(10, -60)).toBe('up');
    expect(classifySwipe(-10, 60)).toBe('down');
  });
});

describe('settleTarget', () => {
  it('커버와 격자 사이에서는 가던 방향 끝으로', () => {
    expect(settleTarget(300, 900, 'down')).toBe(900);
    expect(settleTarget(600, 900, 'up')).toBe(0);
  });
  it('커버 위·격자 안이면 그대로', () => {
    expect(settleTarget(0, 900, 'up')).toBeNull();
    expect(settleTarget(900, 900, 'down')).toBeNull();
    expect(settleTarget(1500, 900, 'up')).toBeNull();
  });
});

describe('easeInOutCubic', () => {
  it('0과 1에서 끝점, 범위 밖은 자른다', () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(1)).toBe(1);
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5);
    expect(easeInOutCubic(2)).toBe(1);
  });
});
