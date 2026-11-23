import { describe, expect, it } from 'vitest';
import { parseCaptionLayout, type CaptionLayoutId } from '@/lib/caption-presets';
import { changeCaptionLayout, deriveSlots, type FrameInputs, type SlotOverrides } from '@/lib/slots';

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
    for (const value of [undefined, null, '', 'unknown', 0, {}, ['film']]) expect(parseCaptionLayout(value)).toBe('classic');
    for (const value of ['classic', 'film', 'camera', 'photographer'] as CaptionLayoutId[]) expect(parseCaptionLayout(value)).toBe(value);
  });

  it('clears all text edits when changing layouts while preserving a manual logo', () => {
    const original: SlotOverrides = { topLeft: '', bottomLeft: 'a', topRight: 'b', bottomRight: 'c', logo: { kind: 'text', text: '직접 로고' } };
    expect(changeCaptionLayout(original, 'classic')).toBe(original);
    const changed = changeCaptionLayout(original, 'film');
    expect(changed).toEqual({ layout: 'film', logo: original.logo });
    expect(changeCaptionLayout(changed, 'film')).toBe(changed);
    expect(original).toEqual({ topLeft: '', bottomLeft: 'a', topRight: 'b', bottomRight: 'c', logo: { kind: 'text', text: '직접 로고' } });
    for (const logo of [{ kind: 'none' }, { kind: 'source', source: 'camera' }, { kind: 'source', source: 'film' }] as const) {
      expect(changeCaptionLayout({ topRight: '직접 입력', logo }, 'camera')).toEqual({ layout: 'camera', logo });
    }
  });
});
