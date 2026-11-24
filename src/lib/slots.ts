import type { Camera, Film } from '@/lib/models';
import { CAPTION_LAYOUT_PRESETS, parseCaptionLayout, type CaptionField, type CaptionLayoutId } from '@/lib/caption-presets';
import type { PhotoTransform } from '@/lib/transform';

export type TextSlot = 'topLeft' | 'bottomLeft' | 'topRight' | 'bottomRight';
export type LogoSlot =
  | { kind: 'image'; logoId: string; source: 'camera' | 'film' }
  | { kind: 'text'; text: string }
  | { kind: 'none' };
export type LogoOverride = { kind: 'source'; source: 'camera' | 'film' } | { kind: 'text'; text: string } | { kind: 'none' };
/** transform은 장별 사진 방향 — 편집기 공통 overrides에는 두지 않고 저장·렌더 직전에 그 장의 값으로 채운다. */
export type SlotOverrides = Partial<Record<TextSlot, string>> & { logo?: LogoOverride; layout?: CaptionLayoutId; transform?: PhotoTransform };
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

export function changeCaptionLayout(overrides: SlotOverrides, layout: CaptionLayoutId): SlotOverrides {
  if (parseCaptionLayout(overrides.layout) === layout) return overrides;
  const next = { ...overrides, layout };
  delete next.topLeft; delete next.bottomLeft; delete next.topRight; delete next.bottomRight;
  return next;
}

export function deriveSlots(input: FrameInputs, overrides: SlotOverrides = {}): FrameSlots {
  const iso = clean(input.iso);
  const aperture = clean(input.aperture);
  const shutter = clean(input.shutter);
  const normalizedIso = iso ? (/^iso/i.test(iso) ? iso : `ISO${iso}`) : '';
  const settings = [
    normalizedIso,
    aperture ? (/^f/i.test(aperture) ? aperture : `F${aperture}`) : '',
    shutter ? (/s$/i.test(shutter) ? shutter : `${shutter}s`) : '',
  ].filter(Boolean).join(' ');
  const photographer = clean(input.photographer);
  const date = clean(input.date).replaceAll('-', '.');
  const preset = CAPTION_LAYOUT_PRESETS[parseCaptionLayout(overrides.layout)];
  const fields: Record<CaptionField, string> = {
    settings, photographer: photographer ? `Shot by ©${photographer}` : '', date,
    camera: [input.camera?.brand, input.camera?.model].filter(Boolean).join(' '),
    lens: input.camera?.lens ?? '',
    film: input.film ? `${input.film.brand} ${input.film.name}`.trim() : '',
    iso: normalizedIso,
  };
  function text(slot: TextSlot): string {
    const definition = preset.slots[slot];
    return definition.fields.map((field) => fields[field]).filter(Boolean).join(definition.separator);
  }
  let autoLogo: LogoSlot = { kind: 'none' };
  for (const source of preset.autoLogoOrder) {
    const item = input[source];
    if (item?.logoId) { autoLogo = { kind: 'image', logoId: item.logoId, source }; break; }
    if (item?.brand) { autoLogo = { kind: 'text', text: item.brand }; break; }
  }
  const override = overrides.logo;
  const sourceLogo = override?.kind === 'source' ? (override.source === 'camera' ? input.camera?.logoId : input.film?.logoId) : undefined;
  const logo: LogoSlot = override?.kind === 'source'
    ? sourceLogo ? { kind: 'image', logoId: sourceLogo, source: override.source } : { kind: 'none' }
    : override ?? autoLogo;
  return {
    topLeft: overrides.topLeft ?? text('topLeft'),
    bottomLeft: overrides.bottomLeft ?? text('bottomLeft'),
    topRight: overrides.topRight ?? text('topRight'),
    bottomRight: overrides.bottomRight ?? text('bottomRight'),
    logo,
  };
}
