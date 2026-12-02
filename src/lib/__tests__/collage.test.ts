import { describe, expect, it } from 'vitest';
import { albumPageLayoutPhotos, COLLAGE_DESKTOP_GAP, COLLAGE_MOBILE_GAP, CREATE_TILE_ID, SMALL_BLOCK_MAX_HEIGHT, SMALL_BLOCK_MAX_HEIGHT_MOBILE, collageBlockSizes, collageFixedLayoutPages, collageGap, collageLayout, collageLayoutPages, collageLinearLayoutPages, COLLAGE_REFERENCE_WIDTH, COLLAGE_WIDTH_RANGE, evaluateLinear } from '@/lib/layouts/collage';
import { createDemoPhotos } from '@/lib/layouts/demo';
import type { LayoutBox, LayoutPhoto } from '@/lib/layouts/types';

const photos = createDemoPhotos(60);
const epsilon = 1e-7;

function assertNativeRatios(boxes: LayoutBox[], input: LayoutPhoto[]) {
  expect(boxes).toHaveLength(input.length);
  for (const box of boxes) {
    const photo = input.find((item) => item.id === box.id)!;
    expect(box.width).toBeGreaterThan(0); expect(box.height).toBeGreaterThan(0);
    expect(Math.abs(box.width - box.height * photo.width / photo.height)).toBeLessThan(1e-6);
  }
}

function overlappingArea(a: { left: number; top: number; width: number; height: number }, b: { left: number; top: number; width: number; height: number }): number {
  return Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left))
    * Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));
}

describe('collage layout', () => {
  it('uses desktop and mobile gaps and keeps the block sizes in their intended ranges', () => {
    expect(COLLAGE_DESKTOP_GAP).toBe(16); expect(COLLAGE_MOBILE_GAP).toBe(8);
    expect(collageGap(false)).toBe(16); expect(collageGap(true)).toBe(8);
    expect(collageBlockSizes(30, false)).toEqual([6, 6, 6, 6, 6]);
    expect(collageBlockSizes(30, true)).toEqual([4, 4, 4, 4, 4, 4, 3, 3]);
    expect(collageBlockSizes(8, false)).toEqual([5, 3]);
    expect(collageBlockSizes(5, true)).toEqual([3, 2]);
  });

  it.each([[1360, false, 16], [335, true, 8]] as const)('fills blocks at width %i with the correct gutter', (width, mobile, gap) => {
    const sample = photos.slice(0, 30);
    const layout = collageLayout(sample, width, mobile);
    expect(collageLayout(sample, width, mobile)).toEqual(layout);
    assertNativeRatios(layout.boxes, sample);
    expect(layout.blocks.flatMap((block) => block.photoIds)).toEqual(sample.map((photo) => photo.id));
    for (const [index, block] of layout.blocks.entries()) {
      const blockBoxes = layout.boxes.filter((box) => block.photoIds.includes(box.id));
      const regions = [...blockBoxes, ...block.gutters];
      expect(block.gutters).toHaveLength(blockBoxes.length - 1);
      for (const gutter of block.gutters) {
        expect(Math.abs(gutter.width - gap) < epsilon || Math.abs(gutter.height - gap) < epsilon).toBe(true);
      }
      for (let i = 0; i < regions.length; i++) {
        const region = regions[i];
        expect(region.left).toBeGreaterThanOrEqual(-epsilon);
        expect(region.top).toBeGreaterThanOrEqual(block.top - epsilon);
        expect(region.left + region.width).toBeLessThanOrEqual(width + epsilon);
        expect(region.top + region.height).toBeLessThanOrEqual(block.top + block.height + epsilon);
        for (let j = i + 1; j < regions.length; j++) expect(overlappingArea(region, regions[j])).toBeLessThan(1e-6);
      }
      expect(regions.reduce((sum, region) => sum + region.width * region.height, 0)).toBeCloseTo(width * block.height, 5);
      if (index) expect(block.top - layout.blocks[index - 1].top - layout.blocks[index - 1].height).toBeCloseTo(gap, 8);
    }
  });

  it.each([[1360, false, 16], [335, true, 8]] as const)('preserves existing blocks when another page is appended at width %i', (width, mobile, gap) => {
    const first = photos.slice(0, 30);
    const second = photos.slice(30);
    const before = collageLayoutPages([first], width, mobile);
    const after = collageLayoutPages([first, second], width, mobile);
    expect(after.boxes.slice(0, first.length)).toEqual(before.boxes);
    expect(after.blocks.slice(0, before.blocks.length)).toEqual(before.blocks);
    expect(after.blocks[before.blocks.length].top - before.height).toBeCloseTo(gap, 8);
    assertNativeRatios(after.boxes, photos);
  });

  it.each([[1360, false], [335, true]] as const)('preserves a short page as an independent block group at width %i', (width, mobile) => {
    const first = photos.slice(0, 8); const second = photos.slice(8, 13);
    const before = collageLayoutPages([first], width, mobile);
    const after = collageLayoutPages([first, second], width, mobile);
    expect(after.boxes.slice(0, first.length)).toEqual(before.boxes);
    expect(after.blocks.slice(0, before.blocks.length)).toEqual(before.blocks);
    expect(after.blocks.flatMap((block) => block.photoIds)).toEqual([...first, ...second].map((photo) => photo.id));
  });

  it('handles empty pages and small final groups', () => {
    expect(collageLayoutPages([[], []], 1360, false)).toEqual({ width: 1360, height: 0, boxes: [], blocks: [] });
    for (const count of [1, 2, 3, 4, 5, 7, 8]) {
      const subset = photos.slice(0, count);
      const layout = collageLayout(subset, 1360, false);
      assertNativeRatios(layout.boxes, subset);
      expect(layout.boxes.map((box) => box.id)).toEqual(subset.map((photo) => photo.id));
    }
  });
  it('does not blow a lone photo up to the full container width', () => {
    // 앨범에 세로 사진 한 장만 있을 때 폭을 꽉 채우면 화면 높이를 넘는 거대한 칸이 된다
    const single = [{ id: 'one', width: 3, height: 4 }];
    const layout = collageLayout(single, 1360, false);
    expect(layout.boxes[0].height).toBeLessThanOrEqual(1360 * SMALL_BLOCK_MAX_HEIGHT + epsilon);
    expect(layout.boxes[0].left).toBe(0);
    assertNativeRatios(layout.boxes, single);
  });
  it.each([[1360, false, SMALL_BLOCK_MAX_HEIGHT], [335, true, SMALL_BLOCK_MAX_HEIGHT_MOBILE]] as const)('places the create tile first and caps it when the album is empty at width %i', (width, mobile, cap) => {
    const emptyPage = albumPageLayoutPhotos([], true);
    const empty = collageLayout(emptyPage, width, mobile);
    expect(emptyPage).toEqual([{ id: CREATE_TILE_ID, width: 1, height: 1 }]);
    expect(empty.boxes[0]).toMatchObject({ id: CREATE_TILE_ID, left: 0, top: 0 });
    expect(empty.boxes[0].height).toBeCloseTo(width * cap);
    expect(empty.boxes[0].width).toBeCloseTo(empty.boxes[0].height);
    const populated = collageLayoutPages([albumPageLayoutPhotos(photos.slice(0, 8), true), albumPageLayoutPhotos(photos.slice(8, 12), false)], width, mobile);
    expect(populated.boxes[0]).toMatchObject({ id: CREATE_TILE_ID, left: 0, top: 0 });
    expect(populated.boxes.filter((box) => box.id === CREATE_TILE_ID)).toHaveLength(1);
    expect(populated.boxes[0].width).toBeCloseTo(populated.boxes[0].height);
  });
});

describe('collage linear coefficients (CSS 배치)', () => {
  // 실제 앨범처럼: 첫 페이지는 새로 만들기 칸 + 29장, 둘째 페이지 30장, 셋째는 짧은 페이지
  const albumPages: LayoutPhoto[][] = [albumPageLayoutPhotos(photos.slice(0, 29), true), photos.slice(29, 59), photos.slice(59, 60)];
  const cases = [
    { mobile: false, reference: COLLAGE_REFERENCE_WIDTH.desktop, range: COLLAGE_WIDTH_RANGE.desktop, widths: [900, 1280, 1920] },
    { mobile: true, reference: COLLAGE_REFERENCE_WIDTH.mobile, range: COLLAGE_WIDTH_RANGE.mobile, widths: [320, 390, 767] },
  ] as const;

  it.each(cases)('matches the fixed-choice layout within 1px (mobile=$mobile)', ({ mobile, reference, range, widths }) => {
    const linear = collageLinearLayoutPages(albumPages, mobile);
    for (const width of widths) {
      const direct = collageFixedLayoutPages(albumPages, reference, width, mobile, range);
      expect(linear.boxes.map((box) => box.id)).toEqual(direct.boxes.map((box) => box.id));
      expect(Math.abs(evaluateLinear(linear.height, width) - direct.height)).toBeLessThan(1);
      for (const [index, box] of linear.boxes.entries()) {
        const expected = direct.boxes[index];
        for (const edge of ['left', 'top', 'width', 'height'] as const) expect(Math.abs(evaluateLinear(box[edge], width) - expected[edge])).toBeLessThan(1);
      }
    }
  });

  it.each(cases)('equals the current layout exactly at the reference width (mobile=$mobile)', ({ mobile, reference }) => {
    const linear = collageLinearLayoutPages(albumPages, mobile);
    const current = collageLayoutPages(albumPages, reference, mobile);
    expect(evaluateLinear(linear.height, reference)).toBeCloseTo(current.height, 6);
    for (const [index, box] of linear.boxes.entries()) {
      for (const edge of ['left', 'top', 'width', 'height'] as const) expect(evaluateLinear(box[edge], reference)).toBeCloseTo(current.boxes[index][edge], 6);
    }
  });

  it.each(cases)('keeps tiles inside the grid without overlap at every width (mobile=$mobile)', ({ mobile, widths }) => {
    const linear = collageLinearLayoutPages(albumPages, mobile);
    for (const width of widths) {
      const boxes = linear.boxes.map((box) => ({ left: evaluateLinear(box.left, width), top: evaluateLinear(box.top, width), width: evaluateLinear(box.width, width), height: evaluateLinear(box.height, width) }));
      const height = evaluateLinear(linear.height, width);
      for (let i = 0; i < boxes.length; i++) {
        const box = boxes[i];
        expect(box.width).toBeGreaterThan(0); expect(box.height).toBeGreaterThan(0);
        expect(box.left).toBeGreaterThanOrEqual(-1e-6);
        expect(box.left + box.width).toBeLessThanOrEqual(width + 1e-6);
        expect(box.top + box.height).toBeLessThanOrEqual(height + 1e-6);
        for (let j = i + 1; j < boxes.length; j++) expect(overlappingArea(box, boxes[j])).toBeLessThan(1e-6);
      }
    }
  });

  it('keeps native photo ratios at other widths', () => {
    const linear = collageLinearLayoutPages(albumPages, false);
    const byId = new Map(albumPages.flat().map((photo) => [photo.id, photo]));
    for (const width of [900, 1920]) for (const box of linear.boxes) {
      const photo = byId.get(box.id)!;
      expect(Math.abs(evaluateLinear(box.width, width) - evaluateLinear(box.height, width) * photo.width / photo.height)).toBeLessThan(1e-6);
    }
  });
});

// 높이 상한 블록(1~4장)은 기준 폭보다 좁은 폭에서도 격자 폭을 넘지 않아야 한다 — 상한 여부를 가장 좁은 폭에서 판정하는 이유
describe('collage linear coefficients never overflow narrow grids', () => {
  const dims = [[3, 4], [2, 3], [1, 1], [3, 2], [4, 3], [21, 9], [3, 1], [4, 5], [16, 9], [5, 4], [9, 16], [1, 2], [2, 1]] as const;
  function* blocks(count: number): Generator<LayoutPhoto[]> {
    const index = Array<number>(count).fill(0);
    while (true) {
      yield index.map((d, i) => ({ id: `p${i}`, width: dims[d][0], height: dims[d][1] }));
      let k = 0;
      while (k < count && ++index[k] === dims.length) { index[k] = 0; k++; }
      if (k === count) return;
    }
  }
  const cases = [
    { mobile: false, widths: [671, 688, 760, 880, 1000, 1613] },
    { mobile: true, widths: [263, 280, 320, 390, 500, 620, 727] },
  ] as const;
  it.each(cases)('keeps every 1–4 photo block inside the grid (mobile=$mobile)', ({ mobile, widths }) => {
    let worst = 0;
    let smallest = Infinity;
    for (let count = 1; count <= 4; count++) for (const photos of blocks(count)) for (const first of [false, true]) {
      const linear = collageLinearLayoutPages([albumPageLayoutPhotos(photos, first)], mobile);
      for (const width of widths) {
        const height = evaluateLinear(linear.height, width);
        for (const box of linear.boxes) {
          const left = evaluateLinear(box.left, width); const w = evaluateLinear(box.width, width);
          const top = evaluateLinear(box.top, width); const h = evaluateLinear(box.height, width);
          smallest = Math.min(smallest, w, h);
          worst = Math.max(worst, left + w - width, top + h - height, -left);
        }
      }
    }
    expect(worst).toBeLessThan(1e-6);
    expect(smallest).toBeGreaterThan(0);
  }, 60_000);
  it('reproduces the reviewed overflow case within the grid', () => {
    const photos = [{ id: 'a', width: 5, height: 4 }, { id: 'b', width: 5, height: 4 }, { id: 'c', width: 4, height: 5 }, { id: 'd', width: 3, height: 4 }];
    const linear = collageLinearLayoutPages([photos], false);
    const right = Math.max(...linear.boxes.map((box) => evaluateLinear(box.left, 880) + evaluateLinear(box.width, 880)));
    expect(right).toBeLessThanOrEqual(880 + 1e-6);
  });
});
