import { assertPhotos, type LayoutBox, type LayoutPhoto, type PhotoLayout } from '@/lib/layouts/types';

export const COLLAGE_DESKTOP_GAP = 16;
export const COLLAGE_MOBILE_GAP = 8;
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

function place(tree: Tree, left: number, top: number, width: number, height: number, gap: number, boxes: LayoutBox[], gutters: Gutter[]): boolean {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return false;
  if (tree.kind === 'leaf') { boxes.push({ id: tree.photo.id, left, top, width, height }); return true; }
  if (tree.kind === 'horizontal') {
    const firstWidth = tree.first.ratio * height + tree.first.gutterFactor * gap;
    const secondWidth = width - firstWidth - gap;
    gutters.push({ left: left + firstWidth, top, width: gap, height });
    return place(tree.first, left, top, firstWidth, height, gap, boxes, gutters)
      && place(tree.second, left + firstWidth + gap, top, secondWidth, height, gap, boxes, gutters);
  }
  const firstHeight = (width - tree.first.gutterFactor * gap) / tree.first.ratio;
  const secondHeight = height - firstHeight - gap;
  gutters.push({ left, top: top + firstHeight, width, height: gap });
  return place(tree.first, left, top, width, firstHeight, gap, boxes, gutters)
    && place(tree.second, left, top + firstHeight + gap, width, secondHeight, gap, boxes, gutters);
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

function score(height: number, width: number, boxes: LayoutBox[]): number {
  const areas = boxes.map((box) => box.width * box.height);
  const areaRatio = Math.min(...areas) / Math.max(...areas);
  const heightRatio = height / width;
  const targetDistance = Math.abs(Math.log(heightRatio / 0.6));
  const heightPenalty = heightRatio < 0.35 ? (0.35 - heightRatio) * 4 : heightRatio > 0.95 ? (heightRatio - 0.95) * 4 : 0;
  const smallAreaPenalty = areaRatio < 0.15 ? 8 * (0.15 - areaRatio) / 0.15 : 0;
  return targetDistance + heightPenalty + smallAreaPenalty - 0.1 * Math.log(areaRatio);
}

export function collageLayout(photos: LayoutPhoto[], width: number, mobile: boolean, gap = collageGap(mobile)): CollageLayout {
  assertPhotos(photos);
  if (width <= 0 || photos.length === 0) return { width, height: 0, boxes: [], blocks: [] };
  const boxes: LayoutBox[] = [];
  const blocks: CollageBlock[] = [];
  let top = 0;
  let offset = 0;
  for (const size of collageBlockSizes(photos.length, mobile)) {
    const blockPhotos = photos.slice(offset, offset + size);
    let best: { score: number; height: number; boxes: LayoutBox[]; gutters: Gutter[] } | null = null;
    // 장수가 모자란 블록(앨범이 몇 장뿐이거나 페이지 끝)은 폭을 꽉 채우면 사진 한두 장이 화면만큼 커진다.
    // 그런 블록만 높이를 상한으로 묶고 폭을 줄여 왼쪽에 둔다.
    const capHeight = size < (mobile ? 3 : 5) ? width * (mobile ? SMALL_BLOCK_MAX_HEIGHT_MOBILE : SMALL_BLOCK_MAX_HEIGHT) : Infinity;
    for (const tree of candidates(blockPhotos)) {
      const fullHeight = (width - tree.gutterFactor * gap) / tree.ratio;
      const height = Math.min(fullHeight, capHeight);
      const blockWidth = height === fullHeight ? width : height * tree.ratio + tree.gutterFactor * gap;
      const trialBoxes: LayoutBox[] = [];
      const trialGutters: Gutter[] = [];
      if (!place(tree, 0, top, blockWidth, height, gap, trialBoxes, trialGutters)) continue;
      const candidateScore = score(height, blockWidth, trialBoxes);
      if (!best || candidateScore < best.score) best = { score: candidateScore, height, boxes: trialBoxes, gutters: trialGutters };
    }
    if (!best) throw new Error('콜라주를 배치할 수 없습니다.');
    boxes.push(...best.boxes);
    blocks.push({ top, height: best.height, photoIds: blockPhotos.map((photo) => photo.id), gutters: best.gutters });
    top += best.height + gap;
    offset += size;
  }
  return { width, height: top - gap, boxes, blocks };
}

// 페이지를 독립적으로 배치해 추가 로딩 시 앞 블록의 배치를 유지한다.
export function collageLayoutPages(pages: LayoutPhoto[][], width: number, mobile: boolean): CollageLayout {
  const gap = collageGap(mobile);
  const boxes: LayoutBox[] = [];
  const blocks: CollageBlock[] = [];
  let top = 0;
  for (const photos of pages) {
    if (!photos.length || width <= 0) continue;
    const page = collageLayout(photos, width, mobile, gap);
    boxes.push(...page.boxes.map((box) => ({ ...box, top: box.top + top })));
    blocks.push(...page.blocks.map((block) => ({ ...block, top: block.top + top, gutters: block.gutters.map((gutter) => ({ ...gutter, top: gutter.top + top })) })));
    top += page.height + gap;
  }
  return { width, height: boxes.length ? top - gap : 0, boxes, blocks };
}
