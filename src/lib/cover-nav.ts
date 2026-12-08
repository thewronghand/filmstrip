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

/** 이동 곡선 — 처음에 빨리 출발하고 끝에서 천천히 멈춘다(조금만 움직여도 한 번에 '슉' 넘어가는 느낌) */
export function easeOutQuart(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - x, 4);
}

/** 손가락을 끄는 중에 세로 이동으로 볼 거리 — 넘으면 손을 떼기 전에 바로 넘긴다 */
export const DRAG_COMMIT_PX = 24;
/** 끄는 중의 세로 이동 판정: 세로로 충분히, 가로보다 더 움직였을 때만. 커버가 2개 이상이 되면 대각선이 가로 넘김 대신 여기서 확정될 수 있어 비율(|dy| > |dx|*1.5 등)을 다시 볼 것 */
export function dragCommit(dx: number, dy: number, threshold = DRAG_COMMIT_PX): 'up' | 'down' | null {
  if (Math.abs(dy) < threshold || Math.abs(dy) <= Math.abs(dx)) return null;
  return dy < 0 ? 'up' : 'down';
}

/**
 * 편집기·상세보기 같은 모달이 열려 있는지 — 열려 있으면 커버가 휠·키·스크롤을 가로채지 않는다.
 * Astryx Dialog는 네이티브 <dialog>라 닫혀 있어도 DOM에 남고 role="alertdialog"를 달고 있다(소유자 화면의 확인 창들).
 * 그래서 <dialog>는 open일 때만 세고, role로 찾는 건 <dialog>가 아닌 요소만 센다.
 */
export function isModalOpen(root: ParentNode): boolean {
  return root.querySelector('dialog[open], :not(dialog)[role="dialog"], :not(dialog)[role="alertdialog"]') !== null;
}
