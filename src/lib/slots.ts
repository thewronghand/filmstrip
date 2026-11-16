import type { Camera, Film } from '@/lib/models';

export type TextSlot = 'topLeft' | 'bottomLeft' | 'topRight' | 'bottomRight';
export type LogoSlot =
  | { kind: 'image'; logoId: string; source: 'camera' | 'film' }
  | { kind: 'text'; text: string }
  | { kind: 'none' };
export type LogoOverride = { kind: 'source'; source: 'camera' | 'film' } | { kind: 'text'; text: string } | { kind: 'none' };
export type SlotOverrides = Partial<Record<TextSlot, string>> & { logo?: LogoOverride };
export type FrameSlots = Record<TextSlot, string> & { logo: LogoSlot };
export interface FrameInputs {
  date: string;
  iso: string;
  aperture: string;
  shutter: string;
  photographer: string;
  camera?: Camera;
  film?: Film;
}

function clean(value: string): string { return value.trim(); }

export function deriveSlots(input: FrameInputs, overrides: SlotOverrides = {}): FrameSlots {
  const iso = clean(input.iso);
  const aperture = clean(input.aperture);
  const shutter = clean(input.shutter);
  const settings = [
    iso ? (/^iso/i.test(iso) ? iso : `ISO${iso}`) : '',
    aperture ? (/^f/i.test(aperture) ? aperture : `F${aperture}`) : '',
    shutter ? (/s$/i.test(shutter) ? shutter : `${shutter}s`) : '',
  ].filter(Boolean).join(' ');
  const photographer = clean(input.photographer);
  const date = clean(input.date).replaceAll('-', '.');
  const autoLogo: LogoSlot = input.camera?.logoId
    ? { kind: 'image', logoId: input.camera.logoId, source: 'camera' }
    : input.camera?.brand
      ? { kind: 'text', text: input.camera.brand }
      : input.film?.logoId
        ? { kind: 'image', logoId: input.film.logoId, source: 'film' }
        : input.film?.brand ? { kind: 'text', text: input.film.brand } : { kind: 'none' };
  const override = overrides.logo;
  const sourceLogo = override?.kind === 'source' ? (override.source === 'camera' ? input.camera?.logoId : input.film?.logoId) : undefined;
  const logo: LogoSlot = override?.kind === 'source'
    ? sourceLogo ? { kind: 'image', logoId: sourceLogo, source: override.source } : { kind: 'none' }
    : override ?? autoLogo;
  return {
    topLeft: overrides.topLeft ?? settings,
    bottomLeft: overrides.bottomLeft ?? [photographer ? `Shot by ©${photographer}` : '', date].filter(Boolean).join(' · '),
    topRight: overrides.topRight ?? [input.camera?.brand, input.camera?.model].filter(Boolean).join(' '),
    bottomRight: overrides.bottomRight ?? [input.camera?.lens, input.film ? `${input.film.brand} ${input.film.name}`.trim() : ''].filter(Boolean).join(' / '),
    logo,
  };
}
