// 003 — NAGOYA 글자와 아래 세로 띠를 한 덩어리로 그린 실루엣. 사진이 이 모양 안에서만 보인다(CSS mask-image).
// 좌표는 사진 영역 기준(폭 840 × 높이 890). 글자 높이 210, 글자 폭 125, 글자 사이 18.
// 글자마다 바로 아래에 같은 폭의 띠가 붙는다(Y만 기둥 폭). 글자 아래쪽이 열린 빈 곳(N의 아래 세모, A의 다리 사이)은
// 띠에 막혀 배경색 홈이 되고, O·G는 바닥을 평평하게 해 띠와 이어진다.

export const SHAPE_W = 840;
export const SHAPE_H = 890;
const W = 125;
const H = 210;
const GAP = 18;
const T = 44;

interface Part { fill: 'white' | 'black'; d: string }

const poly = (pts: Array<[number, number]>, dx: number): string =>
  `M${pts.map(([x, y]) => `${x + dx} ${y}`).join('L')}Z`;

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
  // 바깥은 윗변이 납작한 사다리꼴(다리 굵기 38), 가로획은 높이 0.60~0.72. 속 세모 꼭짓점은 두 안쪽 선이 만나는 곳(u = 31/80)
  const leftIn = (u: number) => 78 - 40 * u;
  const rightIn = (u: number) => 47 + 40 * u;
  const apex = 31 / 80;
  return [
    { fill: 'white', d: poly([[40, 0], [85, 0], [W, H], [0, H]], dx) },
    { fill: 'black', d: poly([[leftIn(1), H], [leftIn(0.72), H * 0.72], [rightIn(0.72), H * 0.72], [rightIn(1), H]], dx) },
    { fill: 'black', d: poly([[leftIn(apex), H * apex], [rightIn(0.6), H * 0.6], [leftIn(0.6), H * 0.6]], dx) },
  ];
}

function letterO(dx: number): Part[] {
  return [
    { fill: 'white', d: archTop(dx, 0, W, H) },
    { fill: 'black', d: stadium(dx + T, T * 0.9, W - 2 * T, H - 1.8 * T) },
  ];
}

function letterG(dx: number): Part[] {
  return [
    ...letterO(dx),
    // 오른쪽 위를 터서 입을 만들고, 가운데에 안쪽으로 들어오는 가로획
    { fill: 'black', d: `M${dx + W / 2} ${H * 0.3}H${dx + W + 1}V${H * 0.5}H${dx + W / 2}Z` },
    { fill: 'white', d: `M${dx + W * 0.5} ${H * 0.5}H${dx + W}V${H * 0.5 + T * 0.85}H${dx + W * 0.5}Z` },
  ];
}

const STEM_L = (W - 50) / 2;
const STEM_R = STEM_L + 50;

function letterY(dx: number): Part[] {
  return [{ fill: 'white', d: poly([[0, 0], [T, 0], [W / 2, H * 0.38], [W - T, 0], [W, 0], [STEM_R, H * 0.6], [STEM_R, H], [STEM_L, H], [STEM_L, H * 0.6]], dx) }];
}

// 글자 · 띠 바닥(계단처럼 들쭉날쭉) · 띠 좌우(Y는 기둥 폭 — 기둥 양쪽 선이 그대로 띠로 내려간다)
const LETTERS: Array<{ draw: (dx: number) => Part[]; bottom: number; bar?: [number, number] }> = [
  { draw: letterN, bottom: 780 },
  { draw: letterA, bottom: 660 },
  { draw: letterG, bottom: 840 },
  { draw: letterO, bottom: 740 },
  { draw: letterY, bottom: SHAPE_H, bar: [STEM_L, STEM_R] },
  { draw: letterA, bottom: 800 },
];

function parts(): Part[] {
  return LETTERS.flatMap(({ draw, bottom, bar }, i) => {
    const dx = i * (W + GAP);
    const [l, r] = bar ?? [0, W];
    // 띠는 글자 바닥선(H)보다 1만큼 위에서 시작해 이음매가 벌어지지 않게 한다
    const strip: Part = { fill: 'white', d: `M${dx + l} ${H - 1}H${dx + r}V${bottom}H${dx + l}Z` };
    return [...draw(dx), strip];
  });
}

/** mask-image로 쓰는 SVG(흰 곳만 사진이 보인다)의 data URL. 칠하는 순서가 중요하다 — 검정(빈 곳)이 글자를 파내고, 띠(흰색)가 홈 아래를 막는다 */
export const SHAPE_MASK = (() => {
  const body = parts().map((p) => `<path fill="${p.fill}" d="${p.d}"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SHAPE_W} ${SHAPE_H}" preserveAspectRatio="none"><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="${SHAPE_W}" height="${SHAPE_H}"><rect width="${SHAPE_W}" height="${SHAPE_H}" fill="black"/>${body}</mask><rect width="${SHAPE_W}" height="${SHAPE_H}" fill="white" mask="url(#m)"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
})();
