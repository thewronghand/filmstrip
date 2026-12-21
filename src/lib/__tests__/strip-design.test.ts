import { describe, expect, it } from 'vitest';
import { BUILTIN_STRIP_DESIGNS, builtinStripDesigns, DEFAULT_STRIP_DESIGN, defaultStripDesign, isBuiltinDesignId, lineLabel, parseStripDesign, resolveStripDesign, stripDesignChoices, stripDesignKey, type StripDesign } from '@/lib/strip-design';
import { deriveSlots, initialSlotOverrides } from '@/lib/slots';

const mine: StripDesign = {
  id: 'mine', name: '내 디자인',
  lines: {
    topLeft: { items: [{ field: 'film', priority: 1 }, { field: 'iso', priority: 4 }], separator: ' · ' },
    bottomLeft: { items: [], separator: ' · ' },
    topRight: { items: [{ field: 'camera', priority: 2 }], separator: ' / ' },
    bottomRight: { items: [{ field: 'lens', priority: 5 }, { field: 'date', priority: 3 }, { field: 'settings', priority: 2 }], separator: ' / ' },
  },
  logos: [{ source: 'film', priority: 3 }, { source: 'camera', priority: 2 }],
};

describe('strip design snapshot', () => {
  it('round-trips through JSON and drops unknown properties', () => {
    const json = JSON.parse(JSON.stringify({ ...mine, extra: 1, logos: mine.logos.map((logo) => ({ ...logo, extra: true })) }));
    expect(parseStripDesign(json)).toEqual(mine);
    expect(stripDesignKey(parseStripDesign(json)!)).toBe(stripDesignKey(mine));
  });
  it.each([
    ['null', null], ['no id', { ...mine, id: '' }], ['unknown field', { ...mine, lines: { ...mine.lines, topLeft: { items: [{ field: 'shutter', priority: 1 }], separator: ' · ' } } }],
    ['bad priority', { ...mine, lines: { ...mine.lines, topLeft: { items: [{ field: 'film', priority: 6 }], separator: ' · ' } } }],
    ['bad separator', { ...mine, lines: { ...mine.lines, topLeft: { items: [], separator: ' - ' } } }],
    ['missing line', { ...mine, lines: { topLeft: mine.lines.topLeft } }],
    ['three logos', { ...mine, logos: [...mine.logos, mine.logos[0]] }],
    ['unknown logo source', { ...mine, logos: [{ source: 'lens', priority: 1 }] }],
  ])('rejects a broken snapshot (%s) and falls back to the default design', (_name, value) => {
    expect(parseStripDesign(value)).toBeNull();
    expect(resolveStripDesign({ design: value })).toEqual(DEFAULT_STRIP_DESIGN);
    // 깨진 스냅숏이어도 구버전 layout이 남아 있으면 그 내장 디자인
    expect(resolveStripDesign({ design: value, layout: 'film' })).toEqual(BUILTIN_STRIP_DESIGNS.film);
  });
  it('resolves a valid snapshot before the legacy layout, and unknown layouts to the default', () => {
    expect(resolveStripDesign({ design: mine, layout: 'film' })).toEqual(mine);
    expect(resolveStripDesign({ layout: 'camera' })).toBe(BUILTIN_STRIP_DESIGNS.camera);
    expect(resolveStripDesign({ layout: 'unknown' })).toBe(DEFAULT_STRIP_DESIGN);
    expect(resolveStripDesign({})).toBe(DEFAULT_STRIP_DESIGN);
  });
  it('derives two-logo slots from a saved JSON snapshot', () => {
    const input = { date: '2026-11-16', iso: '200', aperture: '', shutter: '', photographer: '', camera: { id: 'c', brand: 'Kyocera', model: 'Samurai', lens: '35mm' }, film: { id: 'f', brand: 'Fuji', name: 'C200', iso: 200 } };
    const saved = JSON.parse(JSON.stringify({ design: mine, designId: 'mine' }));
    const slots = deriveSlots(input, saved);
    expect(slots).toMatchObject({ topLeft: 'Fuji C200 · ISO200', bottomLeft: '', topRight: 'Kyocera Samurai', bottomRight: '35mm / 2026.11.16 / ISO200', logo: { kind: 'text', text: 'Fuji' }, logo2: { kind: 'text', text: 'Kyocera' } });
    expect(slots.parts.logos.map((logo) => logo.key)).toEqual(['logo', 'logo2']);
  });
  it('labels lines from their fields', () => {
    expect(lineLabel(mine, 'topLeft')).toBe('필름과 ISO');
    expect(lineLabel(mine, 'bottomLeft')).toBe('왼쪽 아래 줄');
    expect(lineLabel(mine, 'topRight')).toBe('카메라 기종');
    expect(lineLabel(mine, 'bottomRight')).toBe('렌즈, 날짜, 촬영 설정');
    expect(lineLabel(BUILTIN_STRIP_DESIGNS.classic, 'bottomLeft')).toBe('촬영자와 날짜');
  });
  it('resolves camera-only and film-only logo sources without falling back to the other preset', () => {
    const only = (source: 'camera' | 'film') => deriveSlots({ date: '', iso: '', aperture: '', shutter: '', photographer: '', camera: { id: 'c', brand: 'Kyocera', model: 'M', lens: '' } }, { design: { ...mine, logos: [{ source, priority: 1 }] } }).logo;
    expect(only('camera')).toEqual({ kind: 'text', text: 'Kyocera' });
    expect(only('film')).toEqual({ kind: 'none' });
  });
});

describe('two logo slots resolving to the same logo', () => {
  const camera = { id: 'c', brand: 'Kyocera', model: 'Samurai', lens: '', logoId: 'kyocera' };
  const film = { id: 'f', brand: 'Kodak', name: 'Gold 200', iso: 200, logoId: 'kodak' };
  const base = { date: '', iso: '', aperture: '', shutter: '', photographer: '' };
  const two = (first: StripDesign['logos'][number]['source'], second: StripDesign['logos'][number]['source']): StripDesign => ({ ...mine, logos: [{ source: first, priority: 2 }, { source: second, priority: 2 }] });
  it('re-resolves the second automatic slot to the other side', () => {
    const slots = deriveSlots({ ...base, camera, film }, { design: two('camera-first', 'camera-first') });
    expect(slots.logo).toEqual({ kind: 'image', logoId: 'kyocera', source: 'camera' });
    expect(slots.logo2).toEqual({ kind: 'image', logoId: 'kodak', source: 'film' });
  });
  it('respects a manual logo and moves only the automatic slot that repeats it', () => {
    // 구버전 사진의 로고 직접 선택(필름) + 카메라 우선·필름 우선 디자인
    const slots = deriveSlots({ ...base, camera, film }, { design: two('camera-first', 'film-first'), logo: { kind: 'source', source: 'film' } });
    expect(slots.logo).toEqual({ kind: 'image', logoId: 'kodak', source: 'film' });
    expect(slots.logo2).toEqual({ kind: 'image', logoId: 'kyocera', source: 'camera' });
    // 둘째 칸을 직접 골랐으면 첫째 자동 칸이 반대쪽으로
    const second = deriveSlots({ ...base, camera, film }, { design: two('camera-first', 'film-first'), logo2: { kind: 'source', source: 'camera' } });
    expect(second.logo).toEqual({ kind: 'image', logoId: 'kodak', source: 'film' });
  });
  it('draws nothing in the repeating slot when the other side has nothing different', () => {
    const slots = deriveSlots({ ...base, camera }, { design: two('camera-first', 'camera-first') });
    expect(slots.logo).toEqual({ kind: 'image', logoId: 'kyocera', source: 'camera' });
    expect(slots.logo2).toEqual({ kind: 'none' });
    expect(slots.parts.logos.map((logo) => logo.key)).toEqual(['logo']);
    // 텍스트 로고도 같은 글자면 같은 로고로 본다
    const text = deriveSlots({ ...base, camera: { ...camera, logoId: undefined }, film: { ...film, brand: 'Kyocera', logoId: undefined } }, { design: two('camera', 'film') });
    expect(text.logo).toEqual({ kind: 'text', text: 'Kyocera' });
    expect(text.logo2).toEqual({ kind: 'none' });
  });
  it('keeps two identical manual logos as chosen', () => {
    const manual = { kind: 'text', text: '같음' } as const;
    const slots = deriveSlots({ ...base, camera, film }, { design: two('camera', 'film'), logo: manual, logo2: manual });
    expect([slots.logo, slots.logo2]).toEqual([manual, manual]);
  });
  it('records the side a logo resolved to', () => {
    const slots = deriveSlots({ ...base, film }, { design: { ...mine, logos: [{ source: 'camera-first', priority: 2 }] } });
    expect(slots.parts.logos[0]).toMatchObject({ key: 'logo', side: 'film' });
  });
});

describe('editor design choices', () => {
  it('offers both the saved version and the latest preset when they differ', () => {
    const latest = { ...mine, name: '내 디자인', logos: [] };
    const choices = stripDesignChoices(mine, [latest]);
    expect(choices.slice(5).map(({ value, label }) => [value, label])).toEqual([['mine', '내 디자인 (저장된 버전)'], ['latest:mine', '내 디자인']]);
    expect(choices.find((choice) => choice.value === 'latest:mine')?.design).toBe(latest);
    // 같으면 하나만
    expect(stripDesignChoices(mine, [mine]).filter((choice) => choice.design.id === 'mine')).toHaveLength(1);
    // 지워진 프리셋의 스냅숏
    expect(stripDesignChoices(mine, []).at(-1)).toMatchObject({ value: 'mine', label: '내 디자인' });
    expect(stripDesignChoices(BUILTIN_STRIP_DESIGNS.film, []).map((choice) => choice.value)).toEqual(['classic', 'film', 'camera', 'photographer', 'dual-logo']);
  });
});

describe('digital mode strip design', () => {
  const digital = BUILTIN_STRIP_DESIGNS.digital;
  const input = { date: '2026-12-21', iso: '160', aperture: '2', shutter: '1/250', photographer: 'friend' };

  it('keeps the film-mode built-in list and default as they were', () => {
    expect(builtinStripDesigns('film').map((design) => design.id)).toEqual(['classic', 'film', 'camera', 'photographer', 'dual-logo']);
    expect(defaultStripDesign('film')).toBe(DEFAULT_STRIP_DESIGN);
    expect(initialSlotOverrides('film')).toEqual({});
    expect(stripDesignChoices(DEFAULT_STRIP_DESIGN, []).map((choice) => choice.value)).toEqual(['classic', 'film', 'camera', 'photographer', 'dual-logo']);
  });

  it('offers the digital built-in first and starts new edits with it in digital mode', () => {
    expect(builtinStripDesigns('digital').map((design) => design.id)).toEqual(['digital', 'classic', 'film', 'camera', 'photographer', 'dual-logo']);
    expect(defaultStripDesign('digital')).toBe(digital);
    const overrides = initialSlotOverrides('digital');
    expect(overrides).toEqual({ design: digital, designId: 'digital' });
    expect(resolveStripDesign(overrides)).toEqual(digital);
    expect(stripDesignChoices(resolveStripDesign(overrides), [], 'digital')[0]).toMatchObject({ value: 'digital', label: '디지털' });
    // 읽기 전용 내장이라 내 디자인으로 저장하거나 백업으로 들일 수 없다
    expect(isBuiltinDesignId('digital')).toBe(true);
    expect(parseStripDesign(digital)).toEqual(digital);
  });

  it('puts settings, photographer · date on the left and camera, lens / film simulation on the right', () => {
    const slots = deriveSlots(input, { ...initialSlotOverrides('digital'), exif: { camera: 'FUJIFILM X-T5', lens: 'XF35mmF1.4 R', film: 'Classic Negative' } });
    expect([slots.topLeft, slots.bottomLeft, slots.topRight, slots.bottomRight]).toEqual(['ISO160 F2 1/250s', 'Shot by ©friend · 2026.12.21', 'FUJIFILM X-T5', 'XF35mmF1.4 R / Classic Negative']);
    // 필름 시뮬레이션이 없으면 렌즈만
    expect(deriveSlots(input, { ...initialSlotOverrides('digital'), exif: { lens: 'XF35mmF1.4 R' } }).bottomRight).toBe('XF35mmF1.4 R');
    // 좁으면 필름 시뮬레이션이 렌즈보다 먼저 빠진다
    const priorities = Object.fromEntries(digital.lines.bottomRight.items.map((item) => [item.field, item.priority]));
    expect(priorities.film).toBeGreaterThan(priorities.lens);
    // 로고는 카메라 프리셋 로고만(필름 로고로 넘어가지 않음)
    expect(digital.logos).toEqual([{ source: 'camera', priority: 2 }]);
  });
});
