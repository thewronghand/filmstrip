import { describe, expect, it } from 'vitest';
import { changeStripDesign, deriveSlots as deriveFull, type FrameInputs, type FrameSlots, type SlotOverrides } from '@/lib/slots';
import { BUILTIN_STRIP_DESIGNS, parseLegacyLayout, type LegacyLayoutId } from '@/lib/strip-design';

// 칸 텍스트·로고만 비교한다(맞춤 계산용 parts는 strip-design 테스트에서 따로 본다)
function visible(slots: FrameSlots): Partial<FrameSlots> {
  const copy: Partial<FrameSlots> = { ...slots };
  delete copy.parts;
  return copy;
}
const deriveSlots = (...args: Parameters<typeof deriveFull>) => visible(deriveFull(...args));

const input: FrameInputs = {
  date: '2026-11-16', iso: '100', aperture: '5.6', shutter: '1/500', photographer: 'thewronghand',
  camera: { id: 'c', brand: 'Kyocera', model: 'Samurai', lens: '25-75mm F3.5-4.3' },
  film: { id: 'f', brand: 'Fuji', name: 'C200', iso: 200 },
};

describe('caption slots', () => {
  it('derives all text and falls back to the camera brand', () => {
    expect(deriveSlots(input)).toEqual({
      topLeft: 'ISO100 F5.6 1/500s', bottomLeft: 'Shot by ©thewronghand · 2026.11.16',
      topRight: 'Kyocera Samurai', bottomRight: '25-75mm F3.5-4.3 / Fuji C200',
      logo: { kind: 'text', text: 'Kyocera' },
    });
  });
  it('omits missing settings and avoids adding duplicate prefixes and suffixes', () => {
    const result = deriveSlots({ ...input, iso: 'ISO400', aperture: '', shutter: '1/125s', date: '', photographer: '' });
    expect(result.topLeft).toBe('ISO400 1/125s');
    expect(result.bottomLeft).toBe('');
  });
  it('preserves even an empty manual edit until the individual override is removed', () => {
    const overrides: SlotOverrides = { topLeft: '', bottomRight: '직접 쓴 필름' };
    const changed = { ...input, iso: '800', film: { id: 'n', brand: 'Kodak', name: 'Gold', iso: 200 } };
    expect(deriveSlots(changed, overrides).topLeft).toBe('');
    expect(deriveSlots(changed, overrides).bottomRight).toBe('직접 쓴 필름');
    expect(deriveSlots(changed, { bottomRight: overrides.bottomRight }).topLeft).toBe('ISO800 F5.6 1/500s');
    expect(deriveSlots(changed).bottomRight).toContain('Kodak Gold');
  });
  it('follows the current camera or film for a manual source choice', () => {
    const choice = { kind: 'source', source: 'camera' } as const;
    const first = { ...input, camera: { ...input.camera!, logoId: 'old-logo' } };
    const changed = { ...input, camera: { ...input.camera!, logoId: 'new-logo' } };
    expect(deriveSlots(first, { logo: choice }).logo).toEqual({ kind: 'image', source: 'camera', logoId: 'old-logo' });
    expect(deriveSlots(changed, { logo: choice }).logo).toEqual({ kind: 'image', source: 'camera', logoId: 'new-logo' });
    expect(deriveSlots(input, { logo: choice }).logo).toEqual({ kind: 'none' });
    const film = { ...input, film: { ...input.film!, logoId: 'film-logo' } };
    expect(deriveSlots(film, { logo: { kind: 'source', source: 'film' } }).logo).toEqual({ kind: 'image', source: 'film', logoId: 'film-logo' });
    expect(deriveSlots(input, { logo: { kind: 'none' } }).logo).toEqual({ kind: 'none' });
  });

  it.each([
    ['classic', 'ISO100 F5.6 1/500s', 'Shot by ©thewronghand · 2026.11.16', 'Kyocera Samurai', '25-75mm F3.5-4.3 / Fuji C200', 'Kyocera'],
    ['film', 'Fuji C200', 'ISO100 F5.6 1/500s', 'Kyocera Samurai', '2026.11.16', 'Fuji'],
    ['camera', 'Kyocera Samurai', '25-75mm F3.5-4.3', 'ISO100 F5.6 1/500s', 'Fuji C200 · 2026.11.16', 'Kyocera'],
    ['photographer', 'Shot by ©thewronghand', '2026.11.16', 'Kyocera Samurai', 'Fuji C200 · ISO100', 'Kyocera'],
  ] as const)('fills the %s preset', (layout, topLeft, bottomLeft, topRight, bottomRight, logo) => {
    expect(deriveSlots(input, { layout })).toEqual({ topLeft, bottomLeft, topRight, bottomRight, logo: { kind: 'text', text: logo } });
  });

  it('preserves the classic output for missing and explicitly selected layouts, including whitespace', () => {
    const values = {
      ...input, iso: ' iso400 ', aperture: ' f8 ', shutter: ' 1/125S ', date: ' 2026-01-02 ', photographer: ' name ',
      camera: { id: 'c', brand: ' Brand ', model: ' Model ', lens: ' lens ' },
      film: { id: 'f', brand: ' Film ', name: ' Name ', iso: 400 },
    };
    const expected = {
      topLeft: 'iso400 f8 1/125S', bottomLeft: 'Shot by ©name · 2026.01.02',
      topRight: ' Brand   Model ', bottomRight: ' lens  / Film   Name', logo: { kind: 'text', text: ' Brand ' },
    };
    expect(deriveSlots(values)).toEqual(expected);
    expect(deriveSlots(values, { layout: 'classic' })).toEqual(expected);
  });

  it('omits empty values and separators in each preset', () => {
    const empty: FrameInputs = { date: '', iso: '', aperture: '', shutter: '', photographer: '' };
    for (const layout of ['classic', 'film', 'camera', 'photographer'] as const) {
      expect(deriveSlots(empty, { layout })).toEqual({ topLeft: '', bottomLeft: '', topRight: '', bottomRight: '', logo: { kind: 'none' } });
    }
    expect(deriveSlots({ ...empty, date: '2026-11-16' }, { layout: 'classic' }).bottomLeft).toBe('2026.11.16');
    expect(deriveSlots({ ...empty, camera: input.camera }, { layout: 'classic' }).bottomRight).toBe('25-75mm F3.5-4.3');
    expect(deriveSlots({ ...empty, date: '2026-11-16' }, { layout: 'camera' }).bottomRight).toBe('2026.11.16');
    expect(deriveSlots({ ...empty, iso: ' iso400 ' }, { layout: 'photographer' }).bottomRight).toBe('iso400');
    expect(deriveSlots({ ...empty, film: input.film }, { layout: 'photographer' }).bottomRight).toBe('Fuji C200');
  });

  it('uses the full film-first automatic logo chain and still honors manual choices', () => {
    const camera = { ...input.camera!, logoId: 'camera-logo' };
    const film = { ...input.film!, logoId: 'film-logo' };
    const result = (changed: FrameInputs, overrides: SlotOverrides = {}) => deriveSlots(changed, { layout: 'film', ...overrides }).logo;
    expect(result({ ...input, camera, film })).toEqual({ kind: 'image', source: 'film', logoId: 'film-logo' });
    expect(result({ ...input, camera, film: { ...film, logoId: undefined } })).toEqual({ kind: 'text', text: 'Fuji' });
    expect(result({ ...input, camera, film: { ...film, logoId: undefined, brand: '' } })).toEqual({ kind: 'image', source: 'camera', logoId: 'camera-logo' });
    expect(result({ ...input, camera: { ...camera, logoId: undefined }, film: { ...film, logoId: undefined, brand: '' } })).toEqual({ kind: 'text', text: 'Kyocera' });
    expect(result({ ...input, camera: { ...camera, logoId: undefined, brand: '' }, film: { ...film, logoId: undefined, brand: '' } })).toEqual({ kind: 'none' });
    expect(result({ ...input, camera, film }, { logo: { kind: 'source', source: 'camera' } })).toEqual({ kind: 'image', source: 'camera', logoId: 'camera-logo' });
    expect(deriveSlots({ ...input, camera, film }, { layout: 'classic' }).logo).toEqual({ kind: 'image', source: 'camera', logoId: 'camera-logo' });
  });

  it('falls back to classic for unknown layout values', () => {
    for (const value of [undefined, null, '', 'unknown', 0, {}, ['film']]) expect(parseLegacyLayout(value)).toBe('classic');
    for (const value of ['classic', 'film', 'camera', 'photographer'] as LegacyLayoutId[]) expect(parseLegacyLayout(value)).toBe(value);
  });

  it('clears all text edits when changing designs while preserving a manual logo', () => {
    const { classic, film, camera } = BUILTIN_STRIP_DESIGNS;
    const original: SlotOverrides = { topLeft: '', bottomLeft: 'a', topRight: 'b', bottomRight: 'c', logo: { kind: 'text', text: '직접 로고' } };
    expect(changeStripDesign(original, classic)).toBe(original);
    const changed = changeStripDesign(original, film);
    expect(changed).toEqual({ design: film, designId: 'film', logo: original.logo });
    expect(changeStripDesign(changed, film)).toBe(changed);
    expect(original).toEqual({ topLeft: '', bottomLeft: 'a', topRight: 'b', bottomRight: 'c', logo: { kind: 'text', text: '직접 로고' } });
    for (const logo of [{ kind: 'none' }, { kind: 'source', source: 'camera' }, { kind: 'source', source: 'film' }] as const) {
      expect(changeStripDesign({ topRight: '직접 입력', logo }, camera)).toEqual({ design: camera, designId: 'camera', logo });
    }
    // 구버전 layout 키는 디자인 스냅숏으로 바뀐다
    expect(changeStripDesign({ layout: 'film' }, camera)).toEqual({ design: camera, designId: 'camera' });
    expect(changeStripDesign({ layout: 'film' }, film)).toEqual({ layout: 'film' });
  });
  it('treats a changed snapshot under the same ID as a different design', () => {
    const mine = { ...BUILTIN_STRIP_DESIGNS.classic, id: 'mine', name: '내 디자인' };
    const edited = { ...mine, logos: [] };
    const selected = changeStripDesign({ topLeft: 'x' }, mine);
    expect(changeStripDesign(selected, mine)).toBe(selected);
    expect(changeStripDesign({ ...selected, topLeft: 'y' }, edited)).toEqual({ design: edited, designId: 'mine' });
  });
  it('keeps the second logo choice only while the design has two logos', () => {
    const two = { ...BUILTIN_STRIP_DESIGNS.classic, id: 'two', logos: [{ source: 'camera', priority: 2 }, { source: 'film', priority: 2 }] } as const;
    const overrides: SlotOverrides = { design: { ...two, logos: [...two.logos] }, designId: 'two', logo: { kind: 'none' }, logo2: { kind: 'text', text: 'F' } };
    expect(changeStripDesign(overrides, BUILTIN_STRIP_DESIGNS.film)).toEqual({ design: BUILTIN_STRIP_DESIGNS.film, designId: 'film', logo: { kind: 'none' } });
  });

  it.each([
    ['5.6', 'F5.6'], ['8', 'F8'], ['f8', 'f8'], ['F2.8', 'F2.8'], ['Auto', 'Auto'], ['자동', '자동'],
  ])('formats aperture %s as %s', (aperture, expected) => {
    expect(deriveSlots({ ...input, iso: '', shutter: '', aperture }).topLeft).toBe(expected);
  });
  it.each([
    ['1/500', '1/500s'], ['2', '2s'], ['0.5', '0.5s'], ['1/125s', '1/125s'], ['Auto', 'Auto'], ['자동', '자동'],
  ])('formats shutter %s as %s', (shutter, expected) => {
    expect(deriveSlots({ ...input, iso: '', aperture: '', shutter }).topLeft).toBe(expected);
  });
  it.each([
    ['400', 'ISO400'], ['ISO400', 'ISO400'], ['iso200', 'iso200'], ['Auto', 'Auto'], ['자동', '자동'],
  ])('formats ISO %s as %s', (iso, expected) => {
    expect(deriveSlots({ ...input, aperture: '', shutter: '', iso }).topLeft).toBe(expected);
  });
});

describe('auto exposure camera', () => {
  const auto = { ...input, iso: '400', camera: { ...input.camera!, autoExposure: true, apertureSpec: 'F3.5', shutterSpec: '1/60–1/500s' } };
  it.each([
    [undefined, 'ISO400 AUTO (F3.5 1/60–1/500s)'],
    [{ aperture: true, shutter: false }, 'ISO400 AUTO (F3.5)'],
    [{ aperture: false, shutter: true }, 'ISO400 AUTO (1/60–1/500s)'],
    [{ aperture: false, shutter: false }, 'ISO400 AUTO'],
  ])('writes the spec choice %j', (exposureSpec, expected) => {
    expect(deriveSlots(auto, exposureSpec ? { exposureSpec } : {}).topLeft).toBe(expected);
  });
  it('omits ISO when it is empty', () => {
    expect(deriveSlots({ ...auto, iso: '' }).topLeft).toBe('AUTO (F3.5 1/60–1/500s)');
  });
  it('drops the parentheses when the preset specs are empty', () => {
    expect(deriveSlots({ ...auto, camera: { ...auto.camera, apertureSpec: '', shutterSpec: ' ' } }).topLeft).toBe('ISO400 AUTO');
    expect(deriveSlots({ ...auto, camera: { ...auto.camera, apertureSpec: undefined } }).topLeft).toBe('ISO400 AUTO (1/60–1/500s)');
  });
  it('ignores the aperture and shutter inputs left on the photo', () => {
    expect(auto.aperture).toBe('5.6');
    expect(deriveSlots(auto).topLeft).not.toContain('5.6');
    expect(deriveSlots({ ...auto, camera: { ...auto.camera, autoExposure: false } }).topLeft).toBe('ISO400 F5.6 1/500s');
  });
  it('keeps the spec choice when the caption layout changes', () => {
    const overrides: SlotOverrides = { exposureSpec: { aperture: false, shutter: true } };
    expect(changeStripDesign(overrides, BUILTIN_STRIP_DESIGNS.film).exposureSpec).toEqual({ aperture: false, shutter: true });
  });
});

