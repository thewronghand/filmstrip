// 커버 화면 조작 판정(순수 함수). 컴포넌트는 이벤트 값만 넘기고 결정은 여기서 한다.

/** 다음·이전 커버 번호(끝에서 처음으로 돈다) */
export function stepCover(index: number, count: number, step: number): number {
  if (count <= 0) return 0;
  return (((index + step) % count) + count) % count;
}

/** 손가락이 움직인 방향 — 처음 기준 거리를 넘은 축으로 정한다. 덜 움직였으면 null */
export type Swipe = 'up' | 'down' | 'left' | 'right';
export function classifySwipe(dx: number, dy: number, threshold = 40): Swipe | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < threshold) return null;
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? 'left' : 'right';
  return dy < 0 ? 'up' : 'down';
}

/**
 * 커버와 격자 사이(0 < y < gridTop)에서 멈췄을 때 붙을 곳.
 * 마지막으로 움직인 방향을 따른다(아래로 가던 중이면 격자, 위로 가던 중이면 커버).
 * 커버 위(0)·격자 안(gridTop 이상)이면 null — 그대로 둔다.
 */
export function settleTarget(y: number, gridTop: number, direction: 'down' | 'up'): number | null {
  if (y <= 1 || y >= gridTop - 1) return null;
  return direction === 'down' ? gridTop : 0;
}

/** 부드러운 이동 곡선 */
export function easeInOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}
