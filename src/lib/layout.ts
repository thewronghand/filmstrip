import type { StripField } from '@/lib/strip-design';
import { LOGO_KEYS, type FrameSlots, type LogoKey, type TextSlot } from '@/lib/slots';

export interface Rect { x: number; y: number; width: number; height: number }
/**
 * 로고 칸. empty면 그리지 않는 칸(값이 없거나 맞춤으로 숨김) — 자리를 차지하지 않고,
 * 편집기에서 고를 수 있게 왼쪽 줄 내용과 로고 묶음 사이 빈 곳에 히트 영역만 둔다(다른 히트 영역과 겹치지 않음).
 */
export interface LogoRegion { key: LogoKey; rect: Rect; empty: boolean }
/** 맞춤으로 숨겨진 요소(직접 고친 줄·직접 고른 로고는 숨겨지지 않는다). */
export type HiddenElement = { kind: 'field'; slot: TextSlot; field: StripField } | { kind: 'logo'; key: LogoKey };

export interface FrameLayout {
  width: number;
  photoHeight: number;
  stripHeight: number;
  height: number;
  margin: number;
  fontSize: number;
  lowerFontSize: number;
  upperY: number;
  lowerY: number;
  logoHeight: number;
  /** 구분선 x — 로고마다 오른쪽에 하나(로고 사이·로고와 오른쪽 텍스트 사이). 로고 칸은 로고 실제 폭이라 구분선이 로고에 붙는다 */
  dividers: number[];
  dividerTop: number;
  dividerHeight: number;
  /** 줄을 그리는 영역(fillText 최대 폭). 맞춤으로 통째로 숨겨진 줄도 원래 자리를 그대로 둔다(그릴 글자는 빈 문자열). */
  regions: Record<TextSlot, Rect> & { logos: LogoRegion[] };
  /** 편집기 줄 히트 영역 — 그리는 영역과 같되, 왼쪽 줄은 빈 로고 칸 히트 영역과 겹치지 않게 그 앞에서 끊는다. */
  hits: Record<TextSlot, Rect>;
  /** 빈 곳이 모자라 히트 영역을 못 만든 그리지 않는 로고 칸 — 편집기가 띠 아래 버튼으로 연다 */
  logoFallbacks: LogoKey[];
  /** 실제로 그릴 줄 텍스트(맞춤 결과) */
  texts: Record<TextSlot, string>;
  hidden: HiddenElement[];
  /** 다 빼도 넘쳐 fillText 최대 폭으로 눌러 담는 상태 */
  overflow: boolean;
}

/** 띠 높이 대비 비율. 모든 치수가 띠 높이에 비례해 미리보기와 원본 내보내기의 결과가 같다. */
export const STRIP_RATIOS = { margin: 0.45, gap: 0.2, upperFont: 0.24, lowerFont: 0.24 * 0.86, logoWidth: 1.6, logoHeight: 0.43, logoFont: 0.24 * 1.12, emptyRight: 0.45 } as const;
/**
 * 글자 폭 측정 — 띠 높이 1 기준 폭을 돌려준다(측정 쪽이 기준 크기 글꼴로 재고 나눈다).
 * 해상도와 무관하게 같은 비율이면 같은 맞춤 결과가 나온다.
 */
export type MeasureText = (text: string, kind: 'upper' | 'lower') => number;
const NO_MEASURE: MeasureText = () => 0;
/**
 * 로고 칸 폭(띠 높이 1 기준) — 로고 실제 폭(이미지는 로고 높이에 맞춘 폭, 글자는 측정 폭), 최대 logoWidth.
 * 폭을 모르면(이미지를 아직 못 불러옴·빈 글자) 최대 폭을 잡는다.
 */
export type MeasureLogo = (key: LogoKey) => number;
const FULL_LOGO: MeasureLogo = () => STRIP_RATIOS.logoWidth;

export function stripHeightFor(width: number, photoHeight: number): number {
  if (!Number.isFinite(width) || !Number.isFinite(photoHeight) || width <= 0 || photoHeight <= 0) {
    throw new Error('사진 크기가 올바르지 않습니다.');
  }
  return Math.max(1, Math.round(Math.min(width, photoHeight) * 0.105));
}

const EMPTY_SLOTS: FrameSlots = {
  topLeft: '', bottomLeft: '', topRight: '', bottomRight: '', logo: { kind: 'none' },
  parts: { lines: { topLeft: { parts: [], separator: '', manual: false }, bottomLeft: { parts: [], separator: '', manual: false }, topRight: { parts: [], separator: '', manual: false }, bottomRight: { parts: [], separator: '', manual: false } }, logos: [], logoCount: 0 },
};

interface Candidate { kind: 'field'; slot: TextSlot; index: number; priority: number; position: number }
interface LogoCandidate { kind: 'logo'; key: LogoKey; priority: number; position: number }

/**
 * 맞춤(fit) — 띠 높이 1 단위로 필요한 너비를 재고, 넘치면 빼서 폭이 줄어드는 요소 중 우선순위가 낮은(숫자가 큰) 것부터 하나씩 뺀다.
 * 같은 우선순위면 나중에 놓인 요소부터(왼쪽 위 → 왼쪽 아래 → 로고 → 오른쪽 위 → 오른쪽 아래 순서의 뒤쪽).
 * 필요 너비 = 여백×2 + 왼쪽 줄 중 넓은 쪽 + 오른쪽 줄 중 넓은 쪽(비면 0.45) + (로고가 있으면 간격 + 로고마다 (로고 실제 폭(최대 1.6) + 간격×2), 없으면 간격×2).
 */
function fit(available: number, slots: FrameSlots, measure: MeasureText, measureLogo: MeasureLogo) {
  const { margin, gap, emptyRight } = STRIP_RATIOS;
  const kept: Record<TextSlot, boolean[]> = {
    topLeft: slots.parts.lines.topLeft.parts.map(() => true), bottomLeft: slots.parts.lines.bottomLeft.parts.map(() => true),
    topRight: slots.parts.lines.topRight.parts.map(() => true), bottomRight: slots.parts.lines.bottomRight.parts.map(() => true),
  };
  const logoKept = new Map(slots.parts.logos.map((logo) => [logo.key, true]));
  const text = (slot: TextSlot): string => {
    const line = slots.parts.lines[slot];
    if (line.manual) return slots[slot];
    return line.parts.filter((_, index) => kept[slot][index]).map((part) => part.text).join(line.separator);
  };
  const required = (): { value: number; left: number; right: number } => {
    const left = Math.max(measure(text('topLeft'), 'upper'), measure(text('bottomLeft'), 'lower'));
    const right = Math.max(measure(text('topRight'), 'upper'), measure(text('bottomRight'), 'lower')) || emptyRight;
    const logos = [...logoKept].filter(([, kept]) => kept).map(([key]) => measureLogo(key));
    return { value: margin * 2 + left + right + (logos.length ? gap + logos.reduce((sum, width) => sum + width + gap * 2, 0) : gap * 2), left, right };
  };
  // 제거 후보는 놓인 순서대로 번호를 매긴다(동점이면 번호가 큰 쪽부터 뺀다)
  const candidates: (Candidate | LogoCandidate)[] = [];
  let position = 0;
  for (const slot of ['topLeft', 'bottomLeft'] as const) {
    const line = slots.parts.lines[slot];
    if (!line.manual) line.parts.forEach((part, index) => candidates.push({ kind: 'field', slot, index, priority: part.priority, position: position++ }));
  }
  for (const logo of slots.parts.logos) if (!logo.manual) candidates.push({ kind: 'logo', key: logo.key, priority: logo.priority, position: position++ });
  for (const slot of ['topRight', 'bottomRight'] as const) {
    const line = slots.parts.lines[slot];
    if (!line.manual) line.parts.forEach((part, index) => candidates.push({ kind: 'field', slot, index, priority: part.priority, position: position++ }));
  }
  candidates.sort((a, b) => b.priority - a.priority || b.position - a.position);
  const hidden: HiddenElement[] = [];
  const remove = (candidate: Candidate | LogoCandidate, value: boolean) => {
    if (candidate.kind === 'logo') logoKept.set(candidate.key, value);
    else kept[candidate.slot][candidate.index] = value;
  };
  // 위·아래 줄 폭이 같아서(동률) 한 줄만 줄여서는 단 폭이 줄지 않는 줄들. 두 줄 모두 남은 자동 요소가 있을 때만.
  const tiedWidestLines = (): Set<TextSlot> => {
    const tied = new Set<TextSlot>();
    for (const [upper, lower] of [['topLeft', 'bottomLeft'], ['topRight', 'bottomRight']] as const) {
      const reducible = (slot: TextSlot) => !slots.parts.lines[slot].manual && kept[slot].some(Boolean);
      const difference = Math.abs(measure(text(upper), 'upper') - measure(text(lower), 'lower'));
      if (difference < 1e-9 && reducible(upper) && reducible(lower)) { tied.add(upper); tied.add(lower); }
    }
    return tied;
  };
  let current = required();
  const remaining = [...candidates];
  while (current.value > available && remaining.length) {
    // 빼면 필요 폭이 실제로 줄어드는 요소(폭을 정하는 넓은 줄의 요소·로고) 중 순서가 가장 앞선 것.
    // 좁은 줄의 요소는 빼도 폭이 그대로라 남긴다.
    let index = remaining.findIndex((candidate) => {
      remove(candidate, false);
      const reduced = required().value < current.value;
      remove(candidate, true);
      return reduced;
    });
    // 단독으로 줄어드는 요소가 없을 때: 한 단(왼쪽·오른쪽)의 가장 넓은 두 줄이 동률이고 둘 다 자동 요소로 줄일 수 있으면
    // 그 두 줄의 요소만 순서대로 뺀다(다음 반복에서 다른 쪽이 줄어든다). 그 밖(넓은 줄이 직접 고친 줄 등)은 멈추고 눌러 담는다.
    if (index < 0) {
      const tied = tiedWidestLines();
      index = remaining.findIndex((candidate) => candidate.kind === 'field' && tied.has(candidate.slot));
      if (index < 0) break;
    }
    const [candidate] = remaining.splice(index, 1);
    remove(candidate, false);
    hidden.push(candidate.kind === 'logo' ? { kind: 'logo', key: candidate.key } : { kind: 'field', slot: candidate.slot, field: slots.parts.lines[candidate.slot].parts[candidate.index].field });
    current = required();
  }
  const texts = { topLeft: text('topLeft'), bottomLeft: text('bottomLeft'), topRight: text('topRight'), bottomRight: text('bottomRight') };
  // 내용이 있었는데 전부 빠진 줄 = 숨겨진 줄
  return { texts, hidden, logoKept, left: current.left, right: current.right, overflow: current.value > available };
}

/**
 * 띠 배치. slots·measure 없이 부르면 크기만 쓰는 용도(빈 띠). 측정은 그리는 쪽과 같은 canvas measureText.
 * 오른쪽 줄은 오른쪽 여백에 붙고, 로고들은 그 왼쪽에 오른쪽부터 쌓이며, 왼쪽 줄은 남은 폭을 쓴다.
 */
export function calculateLayout(width: number, photoHeight: number, slots: FrameSlots = EMPTY_SLOTS, measure: MeasureText = NO_MEASURE, measureLogo: MeasureLogo = FULL_LOGO): FrameLayout {
  const stripHeight = stripHeightFor(width, photoHeight);
  const { margin: marginRatio, gap: gapRatio, upperFont, lowerFont, logoWidth: logoRatio } = STRIP_RATIOS;
  const margin = stripHeight * marginRatio;
  const gap = stripHeight * gapRatio;
  const fontSize = stripHeight * upperFont;
  const usableWidth = width - margin * 2;
  const result = fit(width / stripHeight, slots, measure, measureLogo);
  const measuredRight = result.right * stripHeight;
  // 다 빼도 넘치면 예전처럼 오른쪽을 사용 가능 폭의 42%로 제한하고 fillText 최대 폭으로 눌러 담는다
  const textWidth = result.overflow ? Math.min(usableWidth * 0.42, measuredRight) : measuredRight;
  const textX = width - margin - textWidth;
  const logoWidth = stripHeight * logoRatio;
  const logoTop = photoHeight + stripHeight * 0.2;
  const logoBoxHeight = stripHeight * 0.6;
  const dividers: number[] = [];
  const logos: LogoRegion[] = [];
  // 오른쪽 텍스트에서 왼쪽으로: 간격 · 구분선 · 간격 · 로고
  let edge = textX;
  const present = slots.parts.logos.filter((logo) => result.logoKept.get(logo.key));
  for (const logo of [...present].reverse()) {
    const divider = edge - gap;
    const boxWidth = stripHeight * measureLogo(logo.key);
    const x = divider - gap - boxWidth;
    dividers.unshift(divider);
    logos.unshift({ key: logo.key, rect: { x, y: logoTop, width: boxWidth, height: logoBoxHeight }, empty: false });
    edge = x;
  }
  const leftEnd = present.length ? edge - gap : edge - gap * 2;
  const leftWidth = Math.max(1, leftEnd - margin);
  // 그리지 않는 로고 칸(값 없음·맞춤으로 숨김)은 자리를 차지하지 않는다 — 왼쪽 줄 글자 끝(+간격)과 로고 묶음 사이 빈 곳에만
  // 히트 영역을 둔다(최소 폭 띠 높이×0.6). 빈 곳이 모자라면 히트 영역을 만들지 않고 logoFallbacks로 넘겨 편집기가 띠 아래 버튼으로 연다.
  // 그래서 히트 영역은 글자 위에도, 다른 히트 영역 위에도 놓이지 않는다.
  const ghosts = undrawnLogoKeys(slots, result.logoKept);
  const ghostLimit = margin + result.left * stripHeight + gap;
  const minGhost = stripHeight * 0.6;
  const logoFallbacks: LogoKey[] = [];
  let ghostEdge = leftEnd;
  let firstGhostX: number | null = null;
  for (const key of [...ghosts].reverse()) {
    const width = Math.min(logoWidth, ghostEdge - ghostLimit);
    if (width < minGhost) { logoFallbacks.unshift(key); continue; }
    const x = ghostEdge - width;
    logos.unshift({ key, rect: { x, y: logoTop, width, height: logoBoxHeight }, empty: true });
    firstGhostX = x;
    ghostEdge = x - gap;
  }
  const leftHitWidth = firstGhostX === null ? leftWidth : Math.max(1, Math.min(leftWidth, firstGhostX - gap - margin));
  const rowHeight = stripHeight * 0.35;
  const topY = photoHeight + stripHeight * 0.18;
  const bottomY = photoHeight + stripHeight * 0.5;
  return {
    width, photoHeight, stripHeight, height: photoHeight + stripHeight, margin, fontSize,
    lowerFontSize: stripHeight * lowerFont,
    upperY: photoHeight + stripHeight * 0.36,
    lowerY: photoHeight + stripHeight * 0.68,
    logoHeight: stripHeight * STRIP_RATIOS.logoHeight,
    dividers, dividerTop: photoHeight + stripHeight * 0.25, dividerHeight: stripHeight * 0.5,
    regions: {
      topLeft: { x: margin, y: topY, width: leftWidth, height: rowHeight },
      bottomLeft: { x: margin, y: bottomY, width: leftWidth, height: rowHeight },
      topRight: { x: textX, y: topY, width: textWidth, height: rowHeight },
      bottomRight: { x: textX, y: bottomY, width: textWidth, height: rowHeight },
      logos: [...logos].sort((a, b) => LOGO_KEYS.indexOf(a.key) - LOGO_KEYS.indexOf(b.key)),
    },
    hits: {
      topLeft: { x: margin, y: topY, width: leftHitWidth, height: rowHeight },
      bottomLeft: { x: margin, y: bottomY, width: leftHitWidth, height: rowHeight },
      topRight: { x: textX, y: topY, width: textWidth, height: rowHeight },
      bottomRight: { x: textX, y: bottomY, width: textWidth, height: rowHeight },
    },
    texts: result.texts,
    hidden: result.hidden,
    overflow: result.overflow,
    logoFallbacks,
  };
}

/**
 * 편집기 로고 히트 영역 — 그리는 로고 칸은 로고 실제 폭이라 좁을 수 있어, 가운데를 기준으로 최소 띠 높이×0.6까지 넓힌다.
 * 양쪽으로 간격(구분선까지)보다 더 넓히지 않아 옆 로고·글자 히트 영역과 겹치지 않는다. 빈 칸은 그대로.
 */
export function logoHitRect(layout: Pick<FrameLayout, 'stripHeight'>, region: LogoRegion): Rect {
  const { rect } = region;
  if (region.empty) return rect;
  const grow = Math.min(STRIP_RATIOS.gap * layout.stripHeight, Math.max(0, (layout.stripHeight * 0.6 - rect.width) / 2));
  return { ...rect, x: rect.x - grow, width: rect.width + grow * 2 };
}

/** 디자인에 있지만 그리지 않는 로고 칸(값 없음 또는 맞춤으로 숨김) — 디자인 순서대로. */
function undrawnLogoKeys(slots: FrameSlots, kept: ReadonlyMap<LogoKey, boolean>): LogoKey[] {
  return LOGO_KEYS.slice(0, slots.parts.logoCount).filter((key) => !kept.get(key));
}
