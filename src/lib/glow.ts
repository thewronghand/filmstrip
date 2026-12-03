// 사진 칸 로딩 효과(색 번짐)의 데이터 — 서버·브라우저 공용 순수 모듈.
// 계산·보정·움직임 수치는 합의된 시안(filmstrip-workflow/exec/loading-fx/prototype-v4.html, 안개 모드)을 그대로 옮긴 것이다.
// 임의로 바꾸지 않는다(사용자가 여러 번 조정해 확정한 값).

export interface GlowBlob {
  /** 보정까지 끝난 최종색 */
  c: string;
  /** 중심(칸 대비 0~1) */
  x: number;
  y: number;
  /** 반지름(칸 폭 대비) */
  rx: number;
  ry: number;
  /** 기울기(도) */
  a: number;
}
export interface Glow { v: 1; base: string; blobs: GlowBlob[] }

/** 분석용 축소 폭(px) */
export const GLOW_WIDTH = 48;
/** 아래 캡션 띠로 보고 빼는 비율 */
export const GLOW_STRIP = 0.1;
export const GLOW_MAX_BLOBS = 5;
const K = 8;

// --- OKLab 변환(시안과 같은 식) ---
function toLin(c: number): number { c /= 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }
function fromLin(c: number): number { c = c <= .0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - .055; return Math.round(Math.min(1, Math.max(0, c)) * 255); }
type Lab = [number, number, number];
function rgb2lab(r: number, g: number, b: number): Lab {
  r = toLin(r); g = toLin(g); b = toLin(b);
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  return [.2104542553 * l + .7936177850 * m - .0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .8086757660 * s];
}
function lab2rgb(L: number, a: number, b: number): [number, number, number] {
  const l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.2914855480 * b) ** 3;
  return [fromLin(4.0767416621 * l - 3.3077115913 * m + .2309699292 * s), fromLin(-1.2684380046 * l + 2.6097574011 * m - .3413193965 * s), fromLin(-.0041960863 * l - .7034186147 * m + 1.7076147010 * s)];
}
function hex(rgb: [number, number, number]): string { return `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`; }
/** 시안의 css(k, soft=true, lift, boost) — 밝기 35%+62%·L, 흰쪽으로 lift, 채도 boost배 */
function softColor([L0, a, b]: Lab, lift: number, boost: number): string {
  let L = .35 + .62 * L0;
  L = L + (1 - L) * lift;
  return hex(lab2rgb(L, a * boost, b * boost));
}
const round = (value: number, digits: number) => { const f = 10 ** digits; return Math.round(value * f) / f; };

/**
 * 캡션 띠를 뺀 분석 높이 — 시안과 같은 한 번 반올림: max(8, round(48 × 원본 높이/원본 폭 × 0.9)).
 * ratio는 원본(또는 썸네일)의 높이/폭. 축소본 높이보다 클 수는 없다.
 */
export function glowAnalysisHeight(width: number, ratio: number, fullHeight = Number.POSITIVE_INFINITY): number {
  return Math.min(fullHeight, Math.max(8, Math.round(width * ratio * (1 - GLOW_STRIP))));
}

/**
 * 축소본 RGBA 픽셀(폭 48 기준, 캡션 띠 포함 전체)에서 색 번짐을 계산한다. 같은 입력이면 같은 결과(결정적).
 * OKLab k-평균 8색(farthest-point 초기화) → 3×3 다수결 2회 → 가장 넓은 색은 바탕, 나머지 색 묶음의 모멘트로 타원.
 * ratio: 원본의 높이/폭(분석 높이를 시안처럼 원본 비율에서 한 번만 반올림하려고). 없으면 축소본 비율.
 */
export function glowFromPixels(rgba: ArrayLike<number>, width: number, height: number, ratio = height / width): Glow | null {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || rgba.length < width * height * 4 || !(ratio > 0) || !Number.isFinite(ratio)) return null;
  const W = width, H = glowAnalysisHeight(W, ratio, height), N = W * H;
  const lab: Lab[] = [];
  for (let i = 0; i < N; i++) lab.push(rgb2lab(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]));
  const dist = (p: Lab, q: Lab) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
  const cs: Lab[] = [[...lab[N >> 1]] as Lab];
  while (cs.length < K) {
    let best = lab[0], bd = -1;
    for (const p of lab) { const dd = Math.min(...cs.map((q) => dist(p, q))); if (dd > bd) { bd = dd; best = p; } }
    cs.push([...best] as Lab);
  }
  const lbl = new Int8Array(N);
  for (let it = 0; it < 12; it++) {
    const acc = cs.map(() => [0, 0, 0, 0]);
    lab.forEach((p, i) => {
      let k = 0, bd = Infinity;
      cs.forEach((q, j) => { const dd = dist(p, q); if (dd < bd) { bd = dd; k = j; } });
      lbl[i] = k; acc[k][0] += p[0]; acc[k][1] += p[1]; acc[k][2] += p[2]; acc[k][3]++;
    });
    acc.forEach((a, j) => { if (a[3]) cs[j] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]; });
  }
  // 잡티 정리: 3×3 다수결 두 번
  let cur = lbl;
  for (let pass = 0; pass < 2; pass++) {
    const nx = new Int8Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const cnt = new Array<number>(K).fill(0);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H) cnt[cur[yy * W + xx]]++; }
      let m = cur[y * W + x]; cnt.forEach((v, k) => { if (v > cnt[m]) m = k; }); nx[y * W + x] = m;
    }
    cur = nx;
  }
  const area = new Array<number>(K).fill(0); cur.forEach((k) => area[k]++);
  const base = area.indexOf(Math.max(...area));
  const mist: (GlowBlob & { score: number })[] = [];
  const clamp = (v: number) => Math.min(.9, Math.max(.42, v));
  for (let k = 0; k < K; k++) {
    if (k === base) continue;
    let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
    for (let i = 0; i < N; i++) if (cur[i] === k) { const x = i % W, y = (i / W) | 0; n++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; }
    if (n / N < .008) continue;
    const mx = sx / n, my = sy / n, vxx = sxx / n - mx * mx + 1 / 12, vyy = syy / n - my * my + 1 / 12, vxy = sxy / n - mx * my;
    const tr = (vxx + vyy) / 2, det = Math.sqrt(Math.max(0, ((vxx - vyy) / 2) ** 2 + vxy * vxy));
    const l1 = tr + det;
    let l2 = Math.max(.25, tr - det);
    if (l1 / l2 > 2.25) l2 = l1 / 2.25; // 길쭉함 최대 1.5:1 — 도형 느낌 빼기
    const ang = Math.abs(vxy) < 1e-6 ? (vxx >= vyy ? 0 : 90) : Math.atan2(l1 - vxx, vxy) * 180 / Math.PI;
    const ch = Math.hypot(cs[k][1], cs[k][2]);
    mist.push({
      c: softColor(cs[k], .08, 2.7), x: round((mx + .5) / W, 3), y: round((my + .5) / H, 3),
      rx: round(clamp(1.6 * Math.sqrt(l1) / W), 3), ry: round(clamp(1.6 * Math.sqrt(l2) / W), 3), a: round(ang, 1),
      score: Math.sqrt(n / N) * (.15 + ch * 8),
    });
  }
  mist.sort((a, b) => b.score - a.score);
  return { v: 1, base: softColor(cs[base], .3, 1.9), blobs: mist.slice(0, GLOW_MAX_BLOBS).map(({ c, x, y, rx, ry, a }) => ({ c, x, y, rx, ry, a })) };
}

const HEX = /^#[0-9a-f]{6}$/;
function finiteIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

/** DB·API에서 온 값은 믿지 않는다 — 형식·범위·개수·색 형식을 검사해 알려진 키만 새 객체로 돌려준다. */
export function parseGlow(value: unknown): Glow | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { v, base, blobs } = value as Record<string, unknown>;
  if (v !== 1 || typeof base !== 'string' || !HEX.test(base) || !Array.isArray(blobs) || blobs.length > GLOW_MAX_BLOBS) return null;
  const parsed: GlowBlob[] = [];
  for (const blob of blobs) {
    if (!blob || typeof blob !== 'object' || Array.isArray(blob)) return null;
    const { c, x, y, rx, ry, a } = blob as Record<string, unknown>;
    if (typeof c !== 'string' || !HEX.test(c) || !finiteIn(x, 0, 1) || !finiteIn(y, 0, 1) || !finiteIn(rx, 0, 1) || !finiteIn(ry, 0, 1) || !finiteIn(a, -360, 360)) return null;
    parsed.push({ c, x, y, rx, ry, a });
  }
  return { v: 1, base, blobs: parsed };
}

// --- 화면 배치·움직임(시안 build()의 안개 모드) ---

/**
 * id로 고정되는 난수(시안과 같은 FNV-1a + xorshift 생성기). 서버·브라우저가 같은 값을 낸다.
 * 주의: 시안은 같은 생성기의 첫 값을 로딩 지연(1.5~5초 가짜 대기)에 먼저 써서 번짐은 둘째 값부터 받는다.
 * 여기선 로딩 지연이 없어 첫 값부터 쓰므로 사진별 출발점·속도는 시안 화면과 다르다 — 범위·분포는 같다.
 */
export function glowRandom(seed: string): () => number {
  let h = 2166136261;
  for (const ch of seed) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10000) / 10000; };
}

/** 번짐 높이 환산용 분석 영역 비율(폭/높이). 시안은 썸네일 크기에서 48px 축소본의 분석 높이로 나눈다. */
export function glowAspect(width: number, height: number): number {
  if (!(width > 0) || !(height > 0)) return 1;
  return GLOW_WIDTH / glowAnalysisHeight(GLOW_WIDTH, height / width);
}

/** 번짐 하나의 인라인 스타일(CSS 변수 포함). 같은 id·glow·비율이면 같은 결과 — Math.random을 쓰지 않는다. */
export function glowBlobStyles(id: string, glow: Glow, aspect: number): Record<string, string>[] {
  const r = glowRandom(id);
  return glow.blobs.map((blob) => {
    // 폭 기준 비율 → 칸 % (높이는 칸 비율로 환산), 흐림 여유로 1.35배
    const w = blob.rx * 2 * 135, h = blob.ry * 2 * 135 * aspect;
    const v = (n: number) => `${((r() - .5) * n).toFixed(1)}%`;
    // 번짐 하나당 난수 호출 순서는 시안 build()와 같다(x0·y0·x1·y1·s0·s1·r1·d·delay). 첫 값의 쓰임은 glowRandom 주석 참고
    const x0 = v(40), y0 = v(40), x1 = v(55), y1 = v(55);
    const s0 = (.94 + r() * .06).toFixed(2), s1 = (1.15 + r() * .2).toFixed(2);
    const r1 = `${((r() - .5) * 70).toFixed(0)}deg`, d = `${(6 + r() * 5).toFixed(1)}s`, delay = `${(-r() * 10).toFixed(1)}s`;
    return {
      left: `${(blob.x * 100).toFixed(1)}%`, top: `${(blob.y * 100).toFixed(1)}%`, width: `${w.toFixed(1)}%`, height: `${h.toFixed(1)}%`,
      '--ang': `${blob.a.toFixed(0)}deg`, '--c': blob.c, '--x0': x0, '--y0': y0, '--x1': x1, '--y1': y1,
      '--s0': s0, '--s1': s1, '--r1': r1, '--d': d, '--delay': delay,
    };
  });
}
