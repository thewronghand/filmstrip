import { describe, expect, it } from 'vitest';
import { GLOW_MAX_BLOBS, glowAnalysisHeight, glowAspect, glowBlobStyles, glowFromPixels, glowRandom, parseGlow, type Glow } from '@/lib/glow';

type Rgb = [number, number, number];
const W = 48, H = 32; // 3:2 사진의 48px 축소본(아래 3줄이 캡션 띠로 빠진다: 분석 높이 29)
function image(paint: (x: number, y: number) => Rgb, width = W, height = H): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [r, g, b] = paint(x, y);
    data.set([r, g, b, 255], (y * width + x) * 4);
  }
  return data;
}
const rgb = (color: string): Rgb => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) as Rgb;
const GRAY: Rgb = [128, 128, 128];
const RED: Rgb = [220, 30, 30];
const BLUE: Rgb = [30, 60, 220];

describe('glowFromPixels', () => {
  it('gives a single colour a base only, lifted toward white, and no blobs', () => {
    const glow = glowFromPixels(image(() => GRAY), W, H)!;
    expect(glow.v).toBe(1);
    expect(glow.blobs).toEqual([]);
    const [r, g, b] = rgb(glow.base);
    expect(r).toBe(g); expect(g).toBe(b); // 회색은 채도를 키워도 회색
    expect(r).toBeGreaterThan(128); // 바탕 보정: 밝게(35%+62%·L, 흰쪽 30%)
  });

  it('splits two halves into a base and one blob centred on the other half', () => {
    const glow = glowFromPixels(image((x) => x < W / 2 ? RED : BLUE), W, H)!;
    expect(glow.blobs).toHaveLength(1);
    const blob = glow.blobs[0];
    const [baseR, , baseB] = rgb(glow.base);
    const [blobR, , blobB] = rgb(blob.c);
    // 한쪽이 바탕, 다른 쪽이 번짐
    expect(baseR > baseB).not.toBe(blobR > blobB);
    expect(blob.x).toBeCloseTo(blobR > blobB ? 0.25 : 0.75, 2);
    expect(blob.y).toBeCloseTo(0.5, 2);
    // 반지름은 칸 폭의 42~90%, 길쭉함 1.5:1 이하
    for (const r of [blob.rx, blob.ry]) { expect(r).toBeGreaterThanOrEqual(0.42); expect(r).toBeLessThanOrEqual(0.9); }
  });

  it('picks a small saturated spot before a wide dull region', () => {
    const glow = glowFromPixels(image((x, y) => x >= 20 && x < 26 && y >= 10 && y < 16 ? RED : x >= 30 ? [150, 146, 140] : GRAY), W, H)!;
    expect(glow.blobs.length).toBeGreaterThanOrEqual(1);
    const [r, g, b] = rgb(glow.blobs[0].c);
    expect(r).toBeGreaterThan(g + 60); expect(r).toBeGreaterThan(b + 60);
    expect(glow.blobs[0].x).toBeCloseTo(23 / 48, 1);
  });

  it('ignores the caption strip at the bottom', () => {
    // 아래 3줄(전체 32줄의 10%)은 검은 띠 — 분석에서 빠져 번짐·바탕 어디에도 검정이 없다
    const glow = glowFromPixels(image((_x, y) => y >= 29 ? [0, 0, 0] : [240, 240, 236]), W, H)!;
    expect(glow.blobs).toEqual([]);
    expect(Math.min(...rgb(glow.base))).toBeGreaterThan(200);
  });

  it('caps the elongation at 1.5:1 for a thin band', () => {
    // 세로로 긴 사진(48×96)의 세로 띠 — 긴 축 반지름이 하한(0.42)보다 커서 상한이 실제로 걸린다
    const glow = glowFromPixels(image((x) => x >= 22 && x < 26 ? BLUE : GRAY, 48, 96), 48, 96)!;
    expect(glow.blobs).toHaveLength(1);
    const { rx, ry, a } = glow.blobs[0];
    expect(Math.abs(a)).toBe(90);
    expect(rx).toBeGreaterThan(0.6);
    expect(rx / ry).toBeCloseTo(1.5, 2);
  });

  it('keeps at most five blobs', () => {
    const colors: Rgb[] = [[220, 30, 30], [30, 200, 40], [30, 60, 220], [230, 210, 20], [200, 40, 200], [20, 200, 210], [250, 140, 0], [90, 20, 120]];
    const glow = glowFromPixels(image((x) => colors[Math.floor(x / 6)]), W, H)!;
    expect(glow.blobs).toHaveLength(GLOW_MAX_BLOBS);
    // 서로 다른 색 묶음 5개(채도 2.7배로 비슷한 빨강끼리는 같은 색이 될 수 있어 위치로 구분)
    expect(new Set(glow.blobs.map((blob) => blob.x)).size).toBe(GLOW_MAX_BLOBS);
  });

  it('is deterministic, small and survives its own validator', () => {
    const pixels = image((x, y) => [(x * 5 + y * 3) % 256, (x * 11) % 256, (y * 13) % 256]);
    const first = glowFromPixels(pixels, W, H)!;
    expect(glowFromPixels(pixels, W, H)).toEqual(first);
    expect(parseGlow(JSON.parse(JSON.stringify(first)))).toEqual(first);
    expect(JSON.stringify(first).length).toBeLessThan(512);
    for (const blob of first.blobs) for (const value of [blob.x, blob.y, blob.rx, blob.ry]) expect(Math.round(value * 1000)).toBeCloseTo(value * 1000, 6);
  });

  it('rejects invalid input', () => {
    expect(glowFromPixels(new Uint8ClampedArray(0), 0, 0)).toBeNull();
    expect(glowFromPixels(new Uint8ClampedArray(10), W, H)).toBeNull();
    expect(glowFromPixels(image(() => GRAY), 4.5, H)).toBeNull();
  });
});

describe('parseGlow', () => {
  const valid: Glow = { v: 1, base: '#aabbcc', blobs: [{ c: '#112233', x: 0, y: 1, rx: 0.42, ry: 0.9, a: -45.5 }] };
  it('accepts a valid value and drops unknown keys', () => {
    expect(parseGlow({ ...valid, extra: 1, blobs: [{ ...valid.blobs[0], extra: 'x' }] })).toEqual(valid);
  });
  it.each([
    ['null', null], ['string', '{"v":1}'], ['array', [valid]], ['wrong version', { ...valid, v: 2 }],
    ['bad base', { ...valid, base: 'red' }], ['uppercase base', { ...valid, base: '#AABBCC' }], ['url base', { ...valid, base: 'url(x)' }],
    ['blobs not array', { ...valid, blobs: {} }], ['too many blobs', { ...valid, blobs: Array(6).fill(valid.blobs[0]) }],
    ['bad blob colour', { ...valid, blobs: [{ ...valid.blobs[0], c: '#12345' }] }],
    ['x out of range', { ...valid, blobs: [{ ...valid.blobs[0], x: 1.5 }] }],
    ['negative radius', { ...valid, blobs: [{ ...valid.blobs[0], rx: -0.1 }] }],
    ['NaN', { ...valid, blobs: [{ ...valid.blobs[0], y: Number.NaN }] }],
    ['numeric string', { ...valid, blobs: [{ ...valid.blobs[0], a: '10' }] }],
    ['missing field', { ...valid, blobs: [{ c: '#112233', x: 0, y: 0, rx: 0.5, ry: 0.5 }] }],
    ['null blob', { ...valid, blobs: [null] }],
  ])('rejects %s', (_label, value) => {
    expect(parseGlow(value)).toBeNull();
  });
});

describe('glow motion styles', () => {
  // 시안 prototype-v4.html의 rng를 그대로 옮긴 사본 — 같은 생성기인지 확인한다.
  // (시안은 첫 값을 가짜 로딩 지연에 먼저 써서 번짐은 둘째 값부터 받는다. 구현은 첫 값부터 — 사진별 움직임 값은 시안 화면과 다르고 범위만 같다)
  function prototypeRng(seed: string) { let h = 2166136261; for (const ch of seed) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10000) / 10000; }; }

  it('uses the prototype random generator per id', () => {
    const ours = glowRandom('photo-1'), theirs = prototypeRng('photo-1');
    expect(Array.from({ length: 20 }, ours)).toEqual(Array.from({ length: 20 }, theirs));
    expect(glowRandom('photo-2')()).not.toBe(glowRandom('photo-1')());
  });

  it('rounds the analysis height once from the original ratio, like the prototype', () => {
    // 1200×613: 시안 round(48·613/1200·0.9)=22, 축소본 높이(25)를 다시 반올림하면 23이 된다
    expect(glowAnalysisHeight(48, 613 / 1200)).toBe(22);
    expect(glowAspect(1200, 613)).toBeCloseTo(48 / 22, 6);
    // 원본 비율을 주면 그 높이까지만 본다: 23번째 줄(0부터 22)에만 있는 색은 분석에서 빠진다
    const pixels = image((_x, y) => y === 22 ? RED : GRAY, 48, 25);
    expect(glowFromPixels(pixels, 48, 25, 613 / 1200)!.blobs).toEqual([]);
  });

  it('lays blobs out with the prototype mist formulas and is stable for the same id', () => {
    const glow: Glow = { v: 1, base: '#aabbcc', blobs: [{ c: '#112233', x: 0.25, y: 0.5, rx: 0.5, ry: 0.42, a: 30 }] };
    const aspect = glowAspect(1200, 800);
    expect(aspect).toBeCloseTo(48 / 29, 6);
    const [style] = glowBlobStyles('photo-1', glow, aspect);
    expect(glowBlobStyles('photo-1', glow, aspect)).toEqual([style]);
    const r = prototypeRng('photo-1');
    const v = (n: number) => `${((r() - .5) * n).toFixed(1)}%`;
    expect(style).toEqual({
      left: '25.0%', top: '50.0%', width: `${(0.5 * 270).toFixed(1)}%`, height: `${(0.42 * 270 * aspect).toFixed(1)}%`, '--ang': '30deg', '--c': '#112233',
      '--x0': v(40), '--y0': v(40), '--x1': v(55), '--y1': v(55), '--s0': (.94 + r() * .06).toFixed(2), '--s1': (1.15 + r() * .2).toFixed(2),
      '--r1': `${((r() - .5) * 70).toFixed(0)}deg`, '--d': `${(6 + r() * 5).toFixed(1)}s`, '--delay': `${(-r() * 10).toFixed(1)}s`,
    });
  });
});
