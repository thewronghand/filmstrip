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
/** 자동 노출 카메라일 때 띠 괄호 안에 넣을 프리셋 스펙. 둘 다 켬(기본값)이면 slot_overrides에서 키를 뺀다. */
export interface ExposureSpecChoice { aperture: boolean; shutter: boolean }
export const DEFAULT_EXPOSURE_SPEC: ExposureSpecChoice = { aperture: true, shutter: true };
export type SlotOverrides = Partial<Record<TextSlot, string>> & { logo?: LogoOverride; layout?: CaptionLayoutId; transform?: PhotoTransform; exposureSpec?: ExposureSpecChoice };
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

// 숫자일 때만 단위를 붙이고, 글자(Auto·자동 등)는 입력 그대로 둔다
const NUMBER = /^\d+(?:\.\d+)?$/;
const SHUTTER_NUMBER = /^\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)?$/;
export function formatIso(value: string): string { return NUMBER.test(value) ? `ISO${value}` : value; }
export function formatAperture(value: string): string { return NUMBER.test(value) ? `F${value}` : value; }
export function formatShutter(value: string): string { return SHUTTER_NUMBER.test(value) ? `${value}s` : value; }

/** 저장값 등 알 수 없는 값을 스펙 선택으로 읽는다. 허용 형태가 아니면 기본값(둘 다 켬). */
export function parseExposureSpec(value: unknown): ExposureSpecChoice {
  if (!value || typeof value !== 'object') return DEFAULT_EXPOSURE_SPEC;
  const { aperture, shutter } = value as { aperture?: unknown; shutter?: unknown };
  if (typeof aperture !== 'boolean' || typeof shutter !== 'boolean') return DEFAULT_EXPOSURE_SPEC;
  return { aperture, shutter };
}
export function isDefaultExposureSpec(value: ExposureSpecChoice | undefined): boolean {
  const parsed = parseExposureSpec(value);
  return parsed.aperture && parsed.shutter;
}
/** 스냅숏 비교용 문자열 키. */
export function exposureSpecKey(value: ExposureSpecChoice | undefined): string {
  const parsed = parseExposureSpec(value);
  return `${parsed.aperture ? 1 : 0}:${parsed.shutter ? 1 : 0}`;
}

/** 자동 노출 카메라의 촬영 설정 — `ISO400 AUTO (F3.5 1/60–1/500s)`. 스펙은 사용자가 쓴 그대로. */
function autoExposureSettings(iso: string, camera: Camera, choice: ExposureSpecChoice | undefined): string {
  const selected = parseExposureSpec(choice);
  const specs = [
    selected.aperture ? clean(camera.apertureSpec ?? '') : '',
    selected.shutter ? clean(camera.shutterSpec ?? '') : '',
  ].filter(Boolean);
  return [iso, specs.length ? `AUTO (${specs.join(' ')})` : 'AUTO'].filter(Boolean).join(' ');
}

export function changeCaptionLayout(overrides: SlotOverrides, layout: CaptionLayoutId): SlotOverrides {
  if (parseCaptionLayout(overrides.layout) === layout) return overrides;
  const next = { ...overrides, layout };
  delete next.topLeft; delete next.bottomLeft; delete next.topRight; delete next.bottomRight;
  return next;
}

/** 띠의 촬영 설정 문자열(`ISO100 F5.6 1/500s` 또는 자동 노출 표기). 목록보기도 같은 규칙을 쓴다. */
export function exposureSettingsText(input: Pick<FrameInputs, 'iso' | 'aperture' | 'shutter' | 'camera'>, exposureSpec?: ExposureSpecChoice): string {
  const iso = clean(input.iso);
  const aperture = clean(input.aperture);
  const shutter = clean(input.shutter);
  const normalizedIso = iso ? formatIso(iso) : '';
  // 자동 노출 카메라면 사진에 남은 조리개·셔터 입력값은 띠에 쓰지 않는다(값 자체는 지우지 않음)
  return input.camera?.autoExposure
    ? autoExposureSettings(normalizedIso, input.camera, exposureSpec)
    : [normalizedIso, aperture ? formatAperture(aperture) : '', shutter ? formatShutter(shutter) : ''].filter(Boolean).join(' ');
}

export function deriveSlots(input: FrameInputs, overrides: SlotOverrides = {}): FrameSlots {
  const iso = clean(input.iso);
  const normalizedIso = iso ? formatIso(iso) : '';
  const settings = exposureSettingsText(input, overrides.exposureSpec);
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
