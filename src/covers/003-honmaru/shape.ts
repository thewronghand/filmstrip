// 003 — NAGOYA 글자와 아래 세로 띠를 한 덩어리로 그린 실루엣. 사진이 이 모양 안에서만 보인다(CSS mask-image).
// 좌표는 사진 영역 기준(폭 840 × 높이 890). 굵고 넓은 글자 여섯 개를 가는 틈(9.6)으로 붙여 놓고,
// 글자 사이 틈이 그대로 띠 사이 틈으로 내려간다 — 글자 줄 아래가 가는 틈으로만 나뉜 한 덩어리가 된다.
// Y 밑은 띠 셋으로 나뉜다 — 기둥 폭의 띠와 양팔 아래 좁은 띠 둘(사이 틈은 기둥 양쪽 선에서 내려간다). 이웃 띠는 자기 글자 폭 그대로.
// 글자 아래쪽이 열린 빈 곳(N의 아래 세모, A의 다리 사이, Y의 기둥 양옆)은 배경색 홈으로 남는다.

export const SHAPE_W = 840;
export const SHAPE_H = 890;
const GAP = 9.6;
const W = (SHAPE_W - 5 * GAP) / 6;
const H = 200;
const T = 46;

interface Part { fill: 'white' | 'black'; d: string }

const poly = (pts: Array<[number, number]>, dx: number): string =>
  `M${pts.map(([x, y]) => `${x + dx} ${y}`).join('L')}Z`;

const rect = (x0: number, y0: number, x1: number, y1: number): string => `M${x0} ${y0}H${x1}V${y1}H${x0}Z`;

/** 위쪽만 둥근 사각형(바닥은 평평) — O·G 바깥선 */
function archTop(x: number, y: number, w: number, h: number): string {
  const r = w / 2;
  return `M${x} ${y + h}V${y + r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h}Z`;
}

/** 위아래 모두 둥근 사각형 — O·G 속 빈 곳 */
function stadium(x: number, y: number, w: number, h: number): string {
  const r = w / 2;
  return `M${x} ${y + r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x} ${y + h - r}Z`;
}

function letterN(dx: number): Part[] {
  return [{ fill: 'white', d: poly([[0, 0], [T, 0], [W - T, H * 0.62], [W - T, 0], [W, 0], [W, H], [W - T, H], [T, H * 0.38], [T, H], [0, H]], dx) }];
}

function letterA(dx: number): Part[] {
  // 바깥은 윗변이 납작한 사다리꼴(다리 굵기 L), 가로획은 높이 0.60~0.72. 속 세모 꼭짓점은 두 안쪽 선이 만나는 곳
  const top0 = W * 0.32;
  const top1 = W * 0.68;
  const L = 42;
  const leftIn = (u: number) => top0 + L - top0 * u;
  const rightIn = (u: number) => top1 - L + (W - top1) * u;
  const apex = (top0 + L - (top1 - L)) / (top0 + W - top1);
  return [
    { fill: 'white', d: poly([[top0, 0], [top1, 0], [W, H], [0, H]], dx) },
    { fill: 'black', d: poly([[leftIn(1), H], [leftIn(0.72), H * 0.72], [rightIn(0.72), H * 0.72], [rightIn(1), H]], dx) },
    { fill: 'black', d: poly([[leftIn(apex), H * apex], [rightIn(0.6), H * 0.6], [leftIn(0.6), H * 0.6]], dx) },
  ];
}

function letterO(dx: number): Part[] {
  return [
    { fill: 'white', d: archTop(dx, 0, W, H) },
    { fill: 'black', d: stadium(dx + T, T * 0.85, W - 2 * T, H - 1.7 * T) },
  ];
}

function letterG(dx: number): Part[] {
  return [
    ...letterO(dx),
    // 오른쪽 위를 터서 입을 만들고, 가운데에 안쪽으로 들어오는 가로획
    { fill: 'black', d: rect(dx + W / 2, H * 0.3, dx + W + 1, H * 0.5) },
    { fill: 'white', d: rect(dx + W * 0.5, H * 0.5, dx + W, H * 0.5 + T * 0.8) },
  ];
}

const STEM = 52;
const STEM_L = (W - STEM) / 2;
const STEM_R = STEM_L + STEM;

function letterY(dx: number): Part[] {
  return [{ fill: 'white', d: poly([[0, 0], [T, 0], [W / 2, H * 0.38], [W - T, 0], [W, 0], [STEM_R, H * 0.6], [STEM_R, H], [STEM_L, H], [STEM_L, H * 0.6]], dx) }];
}

const DRAW = [letterN, letterA, letterG, letterO, letterY, letterA];
const X = (i: number) => i * (W + GAP);
const Y_X = X(4);

// 띠: [왼쪽, 오른쪽, 바닥]. 틈은 글자 사이 틈과 같은 자리, Y 밑만 기둥 양옆에 틈을 하나씩 더 둔다(바닥은 계단처럼 들쭉날쭉)
const STRIPS: Array<[number, number, number]> = [
  [X(0), X(0) + W, 780],
  [X(1), X(1) + W, 660],
  [X(2), X(2) + W, 840],
  [X(3), X(3) + W, 740],
  [Y_X, Y_X + STEM_L - GAP, 700],
  [Y_X + STEM_L, Y_X + STEM_R, SHAPE_H],
  [Y_X + STEM_R + GAP, Y_X + W, 760],
  [X(5), X(5) + W, 800],
];

function parts(): Part[] {
  const letters = DRAW.flatMap((draw, i) => draw(X(i)));
  // 띠는 글자 바닥선(H)보다 1만큼 위에서 시작해 이음매가 벌어지지 않게 한다
  const strips = STRIPS.map(([x0, x1, bottom]): Part => ({ fill: 'white', d: rect(x0, H - 1, x1, bottom) }));
  return [...letters, ...strips];
}

/** mask-image로 쓰는 SVG(흰 곳만 사진이 보인다)의 data URL. 칠하는 순서가 중요하다 — 검정(빈 곳)이 글자를 파낸 뒤 띠(흰색)를 얹는다 */
export const SHAPE_MASK = (() => {
  const body = parts().map((p) => `<path fill="${p.fill}" d="${p.d}"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SHAPE_W} ${SHAPE_H}" preserveAspectRatio="none"><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="${SHAPE_W}" height="${SHAPE_H}"><rect width="${SHAPE_W}" height="${SHAPE_H}" fill="black"/>${body}</mask><rect width="${SHAPE_W}" height="${SHAPE_H}" fill="white" mask="url(#m)"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
})();
