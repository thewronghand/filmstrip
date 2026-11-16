import { describe, expect, it } from 'vitest';
import { deriveSlots, type FrameInputs, type SlotOverrides } from '@/lib/slots';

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
});
