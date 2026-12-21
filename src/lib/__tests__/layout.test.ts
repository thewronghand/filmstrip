import { describe, expect, it } from 'vitest';
import { calculateLayout, logoHitRect, type HiddenElement, type MeasureText } from '@/lib/layout';
import { deriveSlots, type FrameInputs, type SlotOverrides } from '@/lib/slots';
import type { StripDesign } from '@/lib/strip-design';

// 글자 수 × 0.24(띠 높이 단위) — 계산을 손으로 따라갈 수 있게 단순한 측정
const measure: MeasureText = (text) => text.length * 0.24;
const input: FrameInputs = {
  date: '2026-11-16', iso: '100', aperture: '5.6', shutter: '1/500', photographer: 'thewronghand',
  camera: { id: 'c', brand: 'Kyocera', model: 'Samurai', lens: '25-75mm F3.5-4.3' },
  film: { id: 'f', brand: 'Fuji', name: 'C200', iso: 200 },
};
// 우선순위: 렌즈 5 → 로고 4 → (3 동점) 필름·날짜·촬영자 → (1) 촬영 설정·카메라
const design: StripDesign = {
  id: 'test', name: '테스트',
  lines: {
    topLeft: { items: [{ field: 'settings', priority: 1 }], separator: ' · ' },
    bottomLeft: { items: [{ field: 'photographer', priority: 3 }, { field: 'date', priority: 3 }], separator: ' · ' },
    topRight: { items: [{ field: 'camera', priority: 1 }], separator: ' · ' },
    bottomRight: { items: [{ field: 'lens', priority: 5 }, { field: 'film', priority: 3 }], separator: ' / ' },
  },
  logos: [{ source: 'camera', priority: 4 }],
};
const overrides: SlotOverrides = { design };
function label(item: HiddenElement): string { return item.kind === 'logo' ? item.key : item.field; }
/** 사진 비율(가로/세로)만 바꿔 가며 숨김 목록을 본다. 세로 1000 고정. */
function hiddenAt(ratio: number, slots = deriveSlots(input, overrides)) {
  return calculateLayout(Math.round(1000 * ratio), 1000, slots, measure);
}

describe('frame layout', () => {
  it('keeps original width and adds a shorter strip proportional to the short side', () => {
    const result = calculateLayout(6000, 4000);
    expect(result.width).toBe(6000);
    expect(result.photoHeight).toBe(4000);
    expect(result.stripHeight).toBe(420);
    expect(result.height).toBe(4420);
    expect(result.fontSize).toBeCloseTo(100.8);
    expect(result.margin).toBeCloseTo(189);
  });
  it('scales dimensions and regions uniformly with image size', () => {
    const slots = deriveSlots(input);
    const large = calculateLayout(6000, 4000, slots, measure);
    const small = calculateLayout(1500, 1000, slots, measure);
    expect(large.stripHeight).toBe(small.stripHeight * 4);
    expect(large.fontSize).toBe(small.fontSize * 4);
    expect(large.margin).toBe(small.margin * 4);
    expect(large.logoHeight).toBe(small.logoHeight * 4);
    expect(large.regions.topRight!.x).toBeCloseTo(small.regions.topRight!.x * 4);
    expect(large.regions.logos[0].rect.x).toBeCloseTo(small.regions.logos[0].rect.x * 4);
  });
  it('keeps left text, logo, divider, and right text separate even when everything overflows', () => {
    const long: MeasureText = () => 1000;
    for (const [width, height] of [[6000, 4000], [1000, 1500]]) {
      const layout = calculateLayout(width, height, deriveSlots(input, { topLeft: 'a', bottomLeft: 'c', topRight: 'b', bottomRight: 'd', logo: { kind: 'text', text: 'L' } }), long);
      const { topLeft, logos: [logo], topRight, bottomRight } = layout.regions;
      expect(layout.overflow).toBe(true);
      expect(topLeft!.x + topLeft!.width).toBeLessThan(logo.rect.x);
      expect(logo.rect.x + logo.rect.width).toBeLessThan(layout.dividers[0]);
      expect(layout.dividers[0]).toBeLessThan(topRight!.x);
      expect(topRight!.x).toBe(bottomRight!.x);
      expect(topRight!.x + topRight!.width).toBeCloseTo(width - layout.margin);
    }
  });
  it('aligns even short right-hand text to the right margin', () => {
    const layout = calculateLayout(6000, 4000, deriveSlots({ ...input, camera: { ...input.camera!, lens: '' }, film: undefined }), measure);
    const width = 'Kyocera Samurai'.length * 0.24 * layout.stripHeight;
    expect(layout.regions.topRight!.width).toBeCloseTo(width);
    expect(layout.regions.topRight!.x + width).toBeCloseTo(layout.width - layout.margin);
  });
  it('uses the short side for portraits and rejects invalid sizes', () => {
    expect(calculateLayout(1000, 1500).stripHeight).toBe(105);
    expect(() => calculateLayout(0, 1000)).toThrow();
    expect(() => calculateLayout(Number.NaN, 1000)).toThrow();
  });
});

describe('strip fit', () => {
  it('removes the lowest priority first and, on ties, the element placed later', () => {
    const order: string[] = [];
    let previous: string[] = [];
    for (let ratio = 3; ratio >= 0.5; ratio -= 0.01) {
      const hidden = hiddenAt(ratio).hidden.map(label);
      // 좁힐수록 숨김은 앞의 목록에 하나씩 더해질 뿐이다
      expect(hidden.slice(0, previous.length)).toEqual(previous);
      for (const item of hidden) if (!order.includes(item)) order.push(item);
      previous = hidden;
    }
    // 필름(우선순위 3)은 렌즈가 빠진 뒤 좁은 줄(오른쪽 아래)에 있어 빼도 폭이 줄지 않으므로 끝까지 남는다
    expect(order).toEqual(['lens', 'logo', 'date', 'photographer']);
    expect(hiddenAt(3).hidden).toEqual([]);
  });
  it('keeps a low-priority element on the narrower line and removes one from the line that sets the width', () => {
    const narrowLine: StripDesign = {
      ...design,
      lines: {
        topLeft: { items: [{ field: 'iso', priority: 5 }], separator: ' · ' },
        bottomLeft: { items: [{ field: 'photographer', priority: 2 }, { field: 'date', priority: 3 }], separator: ' · ' },
        topRight: { items: [{ field: 'camera', priority: 1 }], separator: ' · ' },
        bottomRight: { items: [], separator: ' · ' },
      },
      logos: [],
    };
    const layout = calculateLayout(1000, 1000, deriveSlots({ ...input, photographer: 'me' }, { design: narrowLine }), measure);
    // ISO(5)는 짧은 왼쪽 위 줄이라 남고, 넓은 왼쪽 아래 줄의 날짜(3)가 빠진다
    expect(layout.hidden.map(label)).toEqual(['date']);
    expect(layout.texts.topLeft).toBe('ISO100');
    expect(layout.overflow).toBe(false);
  });
  it('stops and squeezes when only a manually edited line sets the width, instead of removing unrelated elements', () => {
    // 직접 고친 긴 왼쪽 위 줄 + 좁은 자동 왼쪽 아래 줄
    const slots = deriveSlots(input, { ...overrides, topLeft: 'X'.repeat(80) });
    const layout = calculateLayout(1000, 1500, slots, measure);
    expect(layout.overflow).toBe(true);
    expect(layout.hidden.filter((item) => item.kind === 'field' && item.slot === 'bottomLeft')).toEqual([]);
    expect(layout.texts.bottomLeft).toBe('Shot by ©thewronghand · 2026.11.16');
    // 오른쪽·로고는 빼면 폭이 줄어들 때만 빠진다 — 숨긴 요소 하나하나가 실제로 폭을 줄였는지 다시 확인
    const hiddenKeys = layout.hidden.map(label);
    // 필름(3)은 렌즈가 빠진 뒤 좁은 줄이 되어 건너뛰고, 카메라(1)가 빠져 오른쪽 아래가 넓은 줄이 된 다음에야 빠진다
    expect(hiddenKeys).toEqual(['lens', 'logo', 'camera', 'film']);
  });
  it('on a tie between the widest lines removes from those lines, not from an unrelated narrow line', () => {
    const tie: StripDesign = {
      id: 'tie', name: '동률',
      lines: {
        topLeft: { items: [{ field: 'film', priority: 3 }], separator: ' · ' },
        bottomLeft: { items: [{ field: 'camera', priority: 3 }], separator: ' · ' },
        topRight: { items: [{ field: 'date', priority: 1 }], separator: ' · ' },
        bottomRight: { items: [{ field: 'iso', priority: 5 }], separator: ' · ' },
      },
      logos: [],
    };
    // 필름·카메라 텍스트가 같은 길이(15자)라 왼쪽 두 줄이 동률. 오른쪽 위는 직접 고친 긴 줄이라 오른쪽 아래 ISO는 빼도 폭이 줄지 않는다
    const tieInput = { ...input, film: { id: 'f', brand: 'Kyocera', name: 'Samurai', iso: 200 } };
    const slots = deriveSlots(tieInput, { design: tie, topRight: 'Y'.repeat(20) });
    const layout = calculateLayout(1000, 1000, slots, measure);
    expect(layout.hidden.length).toBeGreaterThan(0);
    expect(layout.hidden.map(label)).not.toContain('iso');
    expect(layout.hidden[0]).toEqual({ kind: 'field', slot: 'bottomLeft', field: 'camera' });
  });
  it('gives the same result for the same aspect ratio at any resolution', () => {
    const slots = deriveSlots(input, overrides);
    for (const [width, height] of [[1300, 1000], [920, 1380], [1000, 1000], [2600, 1000]]) {
      const base = calculateLayout(width, height, slots, measure);
      for (const scale of [0.5, 3, 7]) {
        const scaled = calculateLayout(width * scale, height * scale, slots, measure);
        expect(scaled.hidden).toEqual(base.hidden);
        expect(scaled.texts).toEqual(base.texts);
      }
    }
  });
  it('never hides a manually edited line and falls back to squeezing it', () => {
    const manual = 'x'.repeat(40);
    const slots = deriveSlots(input, { ...overrides, bottomLeft: manual });
    const narrow = calculateLayout(600, 1000, slots, measure);
    expect(narrow.texts.bottomLeft).toBe(manual);
    expect(narrow.hidden.some((item) => item.kind === 'field' && item.slot === 'bottomLeft')).toBe(false);
    expect(narrow.overflow).toBe(true);
    expect(narrow.regions.bottomLeft).not.toBeNull();
    // 직접 고른 로고도 자동으로 빼지 않는다
    const logo = calculateLayout(600, 1000, deriveSlots(input, { ...overrides, logo: { kind: 'text', text: 'K' } }), measure);
    expect(logo.hidden.map(label)).not.toContain('logo');
    expect(logo.regions.logos.filter((region) => !region.empty)).toHaveLength(1);
  });
  it('draws nothing for a fully hidden line but keeps its hit area in place so it can be edited', () => {
    const narrow = hiddenAt(0.6);
    expect(narrow.hidden.map(label)).toEqual(expect.arrayContaining(['photographer', 'date']));
    expect(narrow.texts.bottomLeft).toBe('');
    // 원래 자리(왼쪽 위 줄과 같은 x·폭)에 히트 영역이 남는다
    expect(narrow.hits.bottomLeft).toMatchObject({ x: narrow.hits.topLeft.x, width: narrow.hits.topLeft.width });
    expect(narrow.hits.bottomLeft.width).toBeGreaterThan(0);
    // 그 줄을 직접 고치면 자동으로 빼지 않으므로 다시 보인다
    const edited = calculateLayout(600, 1000, deriveSlots(input, { ...overrides, bottomLeft: '직접' }), measure);
    expect(edited.texts.bottomLeft).toBe('직접');
    const empty = calculateLayout(3000, 1000, deriveSlots({ ...input, photographer: '', date: '' }, overrides), measure);
    expect(empty.hits.bottomLeft.width).toBeGreaterThan(0);
    expect(empty.hidden).toEqual([]);
  });
  it('keeps a logo hidden by the fit reachable, without a divider or reserved space', () => {
    const narrow = hiddenAt(0.6);
    expect(narrow.hidden.map(label)).toContain('logo');
    expect(narrow.dividers).toEqual([]);
    // 빈 곳이 있으면 히트 영역, 모자라면 띠 아래 버튼(logoFallbacks) — 둘 중 하나로는 항상 열 수 있다
    const reachable = [...narrow.regions.logos.filter((region) => region.empty).map((region) => region.key), ...narrow.logoFallbacks];
    expect(reachable).toEqual(['logo']);
    expect(narrow.regions.logos.filter((region) => !region.empty)).toEqual([]);
  });
  it('treats empty values as absent from the start', () => {
    const noLens = deriveSlots({ ...input, camera: { ...input.camera!, lens: '' } }, overrides);
    expect(noLens.parts.lines.bottomRight.parts.map((part) => part.field)).toEqual(['film']);
    for (let ratio = 3; ratio >= 0.5; ratio -= 0.05) expect(hiddenAt(ratio, noLens).hidden.map(label)).not.toContain('lens');
  });
  it('places two logos with a divider between them and before the right text', () => {
    const two: StripDesign = { ...design, logos: [{ source: 'camera', priority: 2 }, { source: 'film', priority: 2 }] };
    const layout = calculateLayout(3000, 1000, deriveSlots(input, { design: two }), measure);
    const [first, second] = layout.regions.logos;
    expect(layout.hidden).toEqual([]);
    expect([first.key, second.key]).toEqual(['logo', 'logo2']);
    expect(layout.dividers).toHaveLength(2);
    expect(layout.regions.topLeft!.x + layout.regions.topLeft!.width).toBeLessThan(first.rect.x);
    expect(first.rect.x + first.rect.width).toBeLessThan(layout.dividers[0]);
    expect(layout.dividers[0]).toBeLessThan(second.rect.x);
    expect(second.rect.x + second.rect.width).toBeLessThan(layout.dividers[1]);
    expect(layout.dividers[1]).toBeLessThan(layout.regions.topRight!.x);
    // 좁아지면 동점 로고 중 나중(오른쪽) 로고가 먼저 빠진다
    const narrower = calculateLayout(1250, 1000, deriveSlots(input, { design: { ...two, lines: { ...two.lines, bottomRight: { items: [], separator: ' · ' }, bottomLeft: { items: [], separator: ' · ' } } } }), measure);
    expect(narrower.hidden.map(label)).toEqual(['logo2']);
    expect(narrower.regions.logos.map((region) => [region.key, region.empty])).toEqual([['logo', false], ['logo2', true]]);
    expect(narrower.dividers).toHaveLength(1);
  });
  it('reserves no space for an empty logo slot but keeps a hit area for choosing one', () => {
    const slots = deriveSlots({ ...input, film: undefined }, { design: { ...design, logos: [{ source: 'camera', priority: 2 }, { source: 'film', priority: 2 }] } });
    expect(slots.logo2).toEqual({ kind: 'none' });
    const layout = calculateLayout(3000, 1000, slots, measure);
    expect(layout.dividers).toHaveLength(1);
    expect(layout.regions.logos.map((region) => [region.key, region.empty])).toEqual([['logo', false], ['logo2', true]]);
    const none = calculateLayout(3000, 1000, deriveSlots(input, { design: { ...design, logos: [] } }), measure);
    expect(none.regions.logos).toEqual([]);
    expect(none.dividers).toEqual([]);
  });
  it('never lets an undrawn logo hit area overlap the left line hit areas', () => {
    const overlaps = (a: { x: number; width: number }, b: { x: number; width: number }) => a.x < b.x + b.width && b.x < a.x + a.width;
    const twoEmpty: StripDesign = { ...design, logos: [{ source: 'film', priority: 2 }, { source: 'film', priority: 2 }] };
    for (const ratio of [0.6, 1, 1.3, 1.5, 2, 3]) {
      for (const photographer of ['', 'me', 'thewronghand', 'a'.repeat(40), 'a'.repeat(200)]) {
        const layout = calculateLayout(Math.round(1000 * ratio), 1000, deriveSlots({ ...input, photographer, film: undefined }, { design: twoEmpty }), measure);
        const ghosts = layout.regions.logos.filter((region) => region.empty);
        expect([...ghosts.map((ghost) => ghost.key), ...layout.logoFallbacks].sort()).toEqual(['logo', 'logo2']);
        // 히트 영역은 왼쪽 글자 끝 뒤에만 놓인다(글자 위에 겹치지 않음)
        const leftContentEnd = layout.margin + Math.max(measure(layout.texts.topLeft, 'upper'), measure(layout.texts.bottomLeft, 'lower')) * layout.stripHeight;
        for (const ghost of ghosts) {
          expect(ghost.rect.x).toBeGreaterThanOrEqual(leftContentEnd);
          expect(ghost.rect.width).toBeGreaterThanOrEqual(layout.stripHeight * 0.6 - 1e-9);
          for (const slot of ['topLeft', 'bottomLeft'] as const) expect(overlaps(ghost.rect, layout.hits[slot])).toBe(false);
        }
        if (ghosts.length === 2) expect(overlaps(ghosts[0].rect, ghosts[1].rect)).toBe(false);
        // 빈 곳이 넉넉하면 히트 영역이 생긴다
        if (ratio === 3 && photographer === 'me') expect(ghosts).toHaveLength(2);
        // 넘쳐서 눌러 담는 띠는 빈 곳이 없어 둘 다 띠 아래 버튼으로 간다
        if (layout.overflow) expect(layout.logoFallbacks).toEqual(['logo', 'logo2']);
        // 히트 영역만 줄일 뿐 그리는 폭은 그대로
        expect(layout.regions.topLeft.width).toBeGreaterThanOrEqual(layout.hits.topLeft.width);
      }
    }
  });
});

describe('logo hit rect', () => {
  const y = 0; const height = 10;
  it('widens a narrow drawn logo to 0.6 of the strip height around its center', () => {
    expect(logoHitRect({ stripHeight: 100 }, { key: 'logo', empty: false, rect: { x: 500, y, width: 30, height } })).toEqual({ x: 485, y, width: 60, height });
  });
  it('never grows more than one gap on each side', () => {
    expect(logoHitRect({ stripHeight: 100 }, { key: 'logo', empty: false, rect: { x: 500, y, width: 10, height } })).toEqual({ x: 480, y, width: 50, height });
  });
  it('leaves wide logos and empty slots alone', () => {
    const wide = { key: 'logo' as const, empty: false, rect: { x: 500, y, width: 120, height } };
    expect(logoHitRect({ stripHeight: 100 }, wide)).toEqual(wide.rect);
    const empty = { key: 'logo2' as const, empty: true, rect: { x: 500, y, width: 10, height } };
    expect(logoHitRect({ stripHeight: 100 }, empty)).toEqual(empty.rect);
  });
});
