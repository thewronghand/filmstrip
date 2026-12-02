import { assertPhotos, type LayoutBox, type LayoutPhoto, type PhotoLayout } from '@/lib/layouts/types';

export const COLLAGE_DESKTOP_GAP = 16;
export const COLLAGE_MOBILE_GAP = 8;
// 폰 배치 경계(창 폭). CSS는 globals.css의 @media (max-width: 767px)로 같은 경계를 쓴다
export const COLLAGE_MOBILE_BREAKPOINT = 768;
// 장수가 모자란 블록의 최대 높이(컨테이너 폭 대비)
export const SMALL_BLOCK_MAX_HEIGHT = 0.45;
export const SMALL_BLOCK_MAX_HEIGHT_MOBILE = 0.9;
export const CREATE_TILE_ID = '__filmstrip_create__';
export function collageGap(mobile: boolean): number { return mobile ? COLLAGE_MOBILE_GAP : COLLAGE_DESKTOP_GAP; }

export function albumPageLayoutPhotos(photos: LayoutPhoto[], first: boolean): LayoutPhoto[] {
  return first ? [{ id: CREATE_TILE_ID, width: 1, height: 1 }, ...photos] : photos;
}

type Tree = { ratio: number; gutterFactor: number } & (
  | { kind: 'leaf'; photo: LayoutPhoto }
  | { kind: 'horizontal' | 'vertical'; first: Tree; second: Tree }
);

export interface Gutter { left: number; top: number; width: number; height: number }
export interface CollageBlock { top: number; height: number; photoIds: string[]; gutters: Gutter[] }
export interface CollageLayout extends PhotoLayout { blocks: CollageBlock[] }

// 모든 하위 트리는 폭 = 비율 × 높이 + 간격 계수 × 간격을 만족한다.
function combine(kind: 'horizontal' | 'vertical', first: Tree, second: Tree): Tree {
  if (kind === 'horizontal') return { kind, first, second, ratio: first.ratio + second.ratio, gutterFactor: first.gutterFactor + second.gutterFactor + 1 };
  const ratio = 1 / (1 / first.ratio + 1 / second.ratio);
  const gutterFactor = ratio * (first.gutterFactor / first.ratio + second.gutterFactor / second.ratio - 1);
  return { kind, first, second, ratio, gutterFactor };
}

// 순서가 있는 모든 이진 트리와 분할 위치·방향을 탐색한다.
function candidates(photos: LayoutPhoto[]): Tree[] {
  const memo = new Map<string, Tree[]>();
  function trees(start: number, end: number): Tree[] {
    const key = `${start}:${end}`;
    const cached = memo.get(key);
    if (cached) return cached;
    const result: Tree[] = [];
    if (end - start === 1) {
      const photo = photos[start];
      result.push({ kind: 'leaf', photo, ratio: photo.width / photo.height, gutterFactor: 0 });
    } else {
      for (let split = start + 1; split < end; split++) {
        for (const first of trees(start, split)) for (const second of trees(split, end)) {
          result.push(combine('horizontal', first, second), combine('vertical', first, second));
        }
      }
    }
    memo.set(key, result);
    return result;
  }
  return trees(0, photos.length);
}

// strict가 아니면 음수·0 크기도 그대로 계산한다(선형 계수를 뽑을 때 두 번째 폭에서 쓴다).
function place(tree: Tree, left: number, top: number, width: number, height: number, gap: number, boxes: LayoutBox[], gutters: Gutter[], strict = true): boolean {
  if (strict && (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)) return false;
  if (tree.kind === 'leaf') { boxes.push({ id: tree.photo.id, left, top, width, height }); return true; }
  if (tree.kind === 'horizontal') {
    const firstWidth = tree.first.ratio * height + tree.first.gutterFactor * gap;
    const secondWidth = width - firstWidth - gap;
    gutters.push({ left: left + firstWidth, top, width: gap, height });
    return place(tree.first, left, top, firstWidth, height, gap, boxes, gutters, strict)
      && place(tree.second, left + firstWidth + gap, top, secondWidth, height, gap, boxes, gutters, strict);
  }
  const firstHeight = (width - tree.first.gutterFactor * gap) / tree.first.ratio;
  const secondHeight = height - firstHeight - gap;
  gutters.push({ left, top: top + firstHeight, width, height: gap });
  return place(tree.first, left, top, width, firstHeight, gap, boxes, gutters, strict)
    && place(tree.second, left, top + firstHeight + gap, width, secondHeight, gap, boxes, gutters, strict);
}

export function collageBlockSizes(count: number, mobile: boolean): number[] {
  if (count <= 0) return [];
  const min = mobile ? 3 : 5;
  const max = mobile ? 4 : 7;
  if (count <= max) return [count];
  if (count < min * 2) return [min, count - min];
  const blocks = Math.ceil(count / max);
  const size = Math.floor(count / blocks);
  const extra = count % blocks;
  return Array.from({ length: blocks }, (_, index) => size + (index < extra ? 1 : 0));
}

// 배치 점수 비교 허용 오차(점수는 대략 0~10 규모라 엔진 간 부동소수 차이보다 충분히 크고, 의미 있는 차이보다 충분히 작다)
const SCORE_EPSILON = 1e-9;

function score(height: number, width: number, boxes: LayoutBox[]): number {
  const areas = boxes.map((box) => box.width * box.height);
  const areaRatio = Math.min(...areas) / Math.max(...areas);
  const heightRatio = height / width;
  const targetDistance = Math.abs(Math.log(heightRatio / 0.6));
  const heightPenalty = heightRatio < 0.35 ? (0.35 - heightRatio) * 4 : heightRatio > 0.95 ? (heightRatio - 0.95) * 4 : 0;
  const smallAreaPenalty = areaRatio < 0.15 ? 8 * (0.15 - areaRatio) / 0.15 : 0;
  return targetDistance + heightPenalty + smallAreaPenalty - 0.1 * Math.log(areaRatio);
}

// 블록 하나의 배치 선택: 분할 트리와, 높이 상한에 걸렸는지(걸리면 폭을 줄여 왼쪽에 둔다)
interface BlockChoice { photos: LayoutPhoto[]; tree: Tree; capped: boolean }

function smallBlockCap(size: number, width: number, mobile: boolean): number {
  return size < (mobile ? 3 : 5) ? width * (mobile ? SMALL_BLOCK_MAX_HEIGHT_MOBILE : SMALL_BLOCK_MAX_HEIGHT) : Infinity;
}

// 선택이 정해지면 블록 높이·폭은 컨테이너 폭에 대해 1차식이다(상한도 폭에 비례).
function blockSize(choice: BlockChoice, width: number, mobile: boolean, gap: number): { height: number; blockWidth: number } {
  if (choice.capped) {
    const height = smallBlockCap(choice.photos.length, width, mobile);
    return { height, blockWidth: height * choice.tree.ratio + choice.tree.gutterFactor * gap };
  }
  return { height: (width - choice.tree.gutterFactor * gap) / choice.tree.ratio, blockWidth: width };
}

/**
 * 폭 width에서 블록마다 점수가 가장 좋은 배치를 고른다.
 * 높이 상한 여부는 capRange(격자 폭의 [최소, 최대])의 양 끝에서 판정해 둘 다 걸릴 때만 상한 블록으로 한다.
 * 상한 블록의 폭은 상한비율 × W × 비율 + 간격계수 × 간격이고, 이것이 W보다 작다는 조건(= 상한에 걸리는 조건)은 W의 1차 부등식이라
 * 구간의 양 끝에서 성립하면 구간 전체에서 성립한다 → 고정 배치를 그 구간 어느 폭에 늘여도 격자 밖으로 넘치지 않는다.
 * (간격계수는 세로 분할에서 음수일 수 있어 최소 폭만 보면 넓은 폭에서 넘칠 수 있다.)
 */
function chooseBlocks(photos: LayoutPhoto[], width: number, mobile: boolean, gap: number, capRange: readonly [number, number] = [width, width]): BlockChoice[] {
  const choices: BlockChoice[] = [];
  let offset = 0;
  for (const size of collageBlockSizes(photos.length, mobile)) {
    const blockPhotos = photos.slice(offset, offset + size);
    let best: { score: number; choice: BlockChoice } | null = null;
    // 장수가 모자란 블록(앨범이 몇 장뿐이거나 페이지 끝)은 폭을 꽉 채우면 사진 한두 장이 화면만큼 커진다.
    // 그런 블록만 높이를 상한으로 묶고 폭을 줄여 왼쪽에 둔다.
    const cappedAt = (tree: Tree, at: number) => smallBlockCap(size, at, mobile) < (at - tree.gutterFactor * gap) / tree.ratio;
    for (const tree of candidates(blockPhotos)) {
      const choice: BlockChoice = { photos: blockPhotos, tree, capped: capRange.every((at) => cappedAt(tree, at)) };
      const { height, blockWidth } = blockSize(choice, width, mobile, gap);
      const trialBoxes: LayoutBox[] = [];
      if (!place(tree, 0, 0, blockWidth, height, gap, trialBoxes, [])) continue;
      const candidateScore = score(height, blockWidth, trialBoxes);
      // 점수가 허용 오차 안에서 같으면 먼저 나온 후보(결정적 순서)를 유지한다 — Math.log 등의 마지막 자리 차이로 서버(V8)와 브라우저(JSC)의 배치가 갈리지 않게
      if (!best || candidateScore < best.score - SCORE_EPSILON) best = { score: candidateScore, choice };
    }
    if (!best) throw new Error('콜라주를 배치할 수 없습니다.');
    choices.push(best.choice);
    offset += size;
  }
  return choices;
}

function placeBlocks(choices: BlockChoice[], width: number, mobile: boolean, gap: number, strict: boolean): CollageLayout {
  const boxes: LayoutBox[] = [];
  const blocks: CollageBlock[] = [];
  let top = 0;
  for (const choice of choices) {
    const { height, blockWidth } = blockSize(choice, width, mobile, gap);
    const blockBoxes: LayoutBox[] = [];
    const gutters: Gutter[] = [];
    if (!place(choice.tree, 0, top, blockWidth, height, gap, blockBoxes, gutters, strict)) throw new Error('콜라주를 배치할 수 없습니다.');
    boxes.push(...blockBoxes);
    blocks.push({ top, height, photoIds: choice.photos.map((photo) => photo.id), gutters });
    top += height + gap;
  }
  return { width, height: choices.length ? top - gap : 0, boxes, blocks };
}

export function collageLayout(photos: LayoutPhoto[], width: number, mobile: boolean, gap = collageGap(mobile)): CollageLayout {
  assertPhotos(photos);
  if (width <= 0 || photos.length === 0) return { width, height: 0, boxes: [], blocks: [] };
  return placeBlocks(chooseBlocks(photos, width, mobile, gap), width, mobile, gap, true);
}

/**
 * 배치는 referenceWidth에서 고르고(높이 상한 여부는 capRange 양 끝에서 판정), 그 배치를 폭 width에 그대로 놓는다(배치 선택 고정).
 * 페이지를 독립적으로 배치해 추가 로딩 시 앞 블록의 배치를 유지한다.
 */
export function collageFixedLayoutPages(pages: LayoutPhoto[][], referenceWidth: number, width: number, mobile: boolean, capRange: readonly [number, number] = [referenceWidth, referenceWidth]): CollageLayout {
  if (referenceWidth <= 0 || width <= 0) return { width, height: 0, boxes: [], blocks: [] };
  return placePages(choosePages(pages, referenceWidth, mobile, capRange), width, mobile, width === referenceWidth);
}

function choosePages(pages: LayoutPhoto[][], referenceWidth: number, mobile: boolean, capRange: readonly [number, number]): BlockChoice[][] {
  const gap = collageGap(mobile);
  return pages.filter((photos) => photos.length).map((photos) => { assertPhotos(photos); return chooseBlocks(photos, referenceWidth, mobile, gap, capRange); });
}

function placePages(pages: BlockChoice[][], width: number, mobile: boolean, strict: boolean): CollageLayout {
  const gap = collageGap(mobile);
  const boxes: LayoutBox[] = [];
  const blocks: CollageBlock[] = [];
  let top = 0;
  for (const choices of pages) {
    const page = placeBlocks(choices, width, mobile, gap, strict);
    boxes.push(...page.boxes.map((box) => ({ ...box, top: box.top + top })));
    blocks.push(...page.blocks.map((block) => ({ ...block, top: block.top + top, gutters: block.gutters.map((gutter) => ({ ...gutter, top: gutter.top + top })) })));
    top += page.height + gap;
  }
  return { width, height: boxes.length ? top - gap : 0, boxes, blocks };
}

// 페이지를 독립적으로 배치해 추가 로딩 시 앞 블록의 배치를 유지한다.
export function collageLayoutPages(pages: LayoutPhoto[][], width: number, mobile: boolean): CollageLayout {
  return collageFixedLayoutPages(pages, width, width, mobile);
}

/** 값 = a × 컨테이너 폭 + c (px) */
export interface LinearValue { a: number; c: number }
export interface LinearBox { id: string; left: LinearValue; top: LinearValue; width: LinearValue; height: LinearValue }
export interface LinearCollageLayout { height: LinearValue; boxes: LinearBox[] }

/**
 * 배치를 고르는 기준 폭(격자 폭, px). 배치 점수는 폭에 따라 아주 조금만 달라지므로 모드마다 대표 폭 하나로 고정한다.
 * - 데스크톱: 창 1280px에서 .workspace 좌우 여백 5.2%씩을 뺀 격자 폭(1280 × 0.896 ≈ 1147, 스크롤바가 자리를 차지하지 않는 macOS 기준).
 * - 폰: 창 390px에서 .workspace 좌우 여백 20px씩을 뺀 격자 폭(350).
 */
export const COLLAGE_REFERENCE_WIDTH = { desktop: 1147, mobile: 350 } as const;

/**
 * 각 모드에서 가능한 격자 폭 구간 [최소, 최대](px). 높이 상한 여부를 양 끝에서 판정해, 고정 배치를 이 구간 어느 폭에 늘여도 칸이 격자 밖으로 넘치지 않게 한다.
 * 전제: 구간 밖 폭에서는 넘치지 않는다는 보장이 없다(예: 창 320px보다 좁은 폰).
 * 최소값은 클래식 스크롤바 폭(약 17px)만큼 낮춘다 — html에 scrollbar-gutter: stable이 있어 Windows 등에서는 스크롤바 자리만큼
 * 내용 폭이 줄지만, 폰/데스크톱 미디어쿼리는 스크롤바를 포함한 창 폭으로 갈린다(창 768이면 격자 약 (768 − 17) × 0.896 ≈ 673).
 * - 데스크톱: 최소는 창 768px(폰 경계)에서 .workspace 좌우 5.2%씩을 뺀 688(768 × 0.896 = 688.1)에서 17을 뺀 671,
 *   최대는 .app-shell 최대 폭 1800px에서 같은 여백을 뺀 1613(1800 × 0.896 = 1612.8, 올림 — 스크롤바는 폭을 줄이기만 한다).
 * - 폰: 최소는 창 320px(지원하는 가장 좁은 폰)에서 좌우 20px씩을 뺀 280에서 17을 뺀 263,
 *   최대는 창 767px에서 좌우 5.2%씩을 뺀 688(767 × 0.896 = 687.2, 올림).
 */
export const COLLAGE_WIDTH_RANGE = { desktop: [671, 1613], mobile: [263, 688] } as const;

/**
 * 기준 폭에서 고른 배치의 각 칸 좌표를 폭에 대한 1차식 계수로 낸다.
 * 배치가 고정되면 모든 좌표가 폭의 1차식이므로, 두 폭에서 계산한 값으로 계수를 정확히 얻는다.
 */
export function collageLinearLayoutPages(pages: LayoutPhoto[][], mobile: boolean, referenceWidth: number = mobile ? COLLAGE_REFERENCE_WIDTH.mobile : COLLAGE_REFERENCE_WIDTH.desktop): LinearCollageLayout {
  const w1 = referenceWidth;
  const w2 = referenceWidth * 2;
  const capRange = mobile ? COLLAGE_WIDTH_RANGE.mobile : COLLAGE_WIDTH_RANGE.desktop;
  // 배치는 한 번만 고르고 두 폭에 놓는다
  const choices = choosePages(pages, referenceWidth, mobile, capRange);
  const first = placePages(choices, w1, mobile, true);
  const second = placePages(choices, w2, mobile, false);
  const linear = (v1: number, v2: number): LinearValue => { const a = (v2 - v1) / (w2 - w1); return { a, c: v1 - a * w1 }; };
  return {
    height: linear(first.height, second.height),
    boxes: first.boxes.map((box, index) => {
      const other = second.boxes[index];
      return { id: box.id, left: linear(box.left, other.left), top: linear(box.top, other.top), width: linear(box.width, other.width), height: linear(box.height, other.height) };
    }),
  };
}

/** 계수를 폭 width에서 계산한다(테스트·검증용). */
export function evaluateLinear(value: LinearValue, width: number): number { return value.a * width + value.c; }
