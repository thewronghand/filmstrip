import type { Camera, Film } from '@/lib/models';
import type { ProfileMode } from '@/lib/profile';
import { defaultStripDesign, resolveStripDesign, stripDesignKey, type LegacyLayoutId, type StripDesign, type StripField, type StripLogoSource, type StripPriority } from '@/lib/strip-design';
import type { PhotoTransform } from '@/lib/transform';

export type TextSlot = 'topLeft' | 'bottomLeft' | 'topRight' | 'bottomRight';
export type LogoSlot =
  | { kind: 'image'; logoId: string; source: 'camera' | 'film' }
  | { kind: 'text'; text: string }
  | { kind: 'none' };
export type LogoOverride = { kind: 'source'; source: 'camera' | 'film' } | { kind: 'text'; text: string } | { kind: 'none' };
/** 로고 칸 키 — 디자인의 로고 순서대로 logo(첫째)·logo2(둘째). 직접 고른 로고는 칸별로 overrides에 둔다. */
export type LogoKey = 'logo' | 'logo2';
export const LOGO_KEYS: readonly LogoKey[] = ['logo', 'logo2'];
/** transform은 장별 사진 방향 — 편집기 공통 overrides에는 두지 않고 저장·렌더 직전에 그 장의 값으로 채운다. */
/** 자동 노출 카메라일 때 띠 괄호 안에 넣을 프리셋 스펙. 둘 다 켬(기본값)이면 slot_overrides에서 키를 뺀다. */
export interface ExposureSpecChoice { aperture: boolean; shutter: boolean }
export const DEFAULT_EXPOSURE_SPEC: ExposureSpecChoice = { aperture: true, shutter: true };
/**
 * design은 사진에 남기는 디자인 스냅숏, designId는 고른 프리셋 ID(참고용). layout은 구버전 사진의 띠 구성 ID(읽기 전용 호환).
 */
/** 사진 EXIF에서 읽은 띠 텍스트(편집기 입력 칸 없음). 렌즈는 카메라 프리셋 렌즈보다 우선, 기종·필름 시뮬레이션은 카메라·필름 프리셋이 없을 때만 쓴다. */
export interface ExifText { camera?: string; lens?: string; film?: string }
export type SlotOverrides = Partial<Record<TextSlot, string>> & Partial<Record<LogoKey, LogoOverride>> & {
  design?: StripDesign; designId?: string; layout?: LegacyLayoutId; transform?: PhotoTransform; exposureSpec?: ExposureSpecChoice; exif?: ExifText;
};
/** 맞춤(fit) 계산용 줄 요소. manual이면 직접 고친 줄이라 parts가 비고 자동으로 빼지 않는다. */
export interface LinePart { field: StripField; text: string; priority: StripPriority }
export interface LineParts { parts: LinePart[]; separator: string; manual: boolean }
/** 값이 있는 로고 칸만 들어간다(없음은 처음부터 없는 것으로 친다). manual이면 직접 고른 로고라 자동으로 빼지 않는다. */
/** side는 로고가 실제로 풀린 쪽(카메라·필름). 직접 쓴 텍스트 로고는 없음. */
export interface LogoPart { key: LogoKey; priority: StripPriority; manual: boolean; side?: LogoSide }
export type LogoSide = 'camera' | 'film';
/** logoCount는 디자인의 로고 칸 수(값이 없는 칸 포함). */
export interface StripParts { lines: Record<TextSlot, LineParts>; logos: LogoPart[]; logoCount: number }
/**
 * 줄 텍스트(topLeft 등)는 빼기 전 전체 내용이다. 실제로 그려지는 내용은 layout.ts의 맞춤 결과(layout.texts).
 * logo2는 디자인에 로고가 둘일 때만 있다.
 */
export type FrameSlots = Record<TextSlot, string> & { logo: LogoSlot; logo2?: LogoSlot; parts: StripParts };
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

/** 새 편집의 처음 overrides — 필름 모드는 빈 값(기본 디자인), 디지털 모드는 디지털 내장 디자인 스냅숏. */
export function initialSlotOverrides(mode: ProfileMode): SlotOverrides {
  if (mode === 'film') return {};
  const design = defaultStripDesign(mode);
  return { design, designId: design.id };
}

/** 띠 디자인을 바꾼다 — 직접 고친 텍스트 줄은 초기화하고 로고 선택은 유지한다(새 디자인에 없는 로고 칸의 선택만 뺀다). */
export function changeStripDesign(overrides: SlotOverrides, design: StripDesign): SlotOverrides {
  const current = resolveStripDesign(overrides);
  if ((overrides.designId ?? current.id) === design.id && stripDesignKey(current) === stripDesignKey(design)) return overrides;
  const next: SlotOverrides = { ...overrides, design, designId: design.id };
  delete next.layout;
  delete next.topLeft; delete next.bottomLeft; delete next.topRight; delete next.bottomRight;
  LOGO_KEYS.forEach((key, index) => { if (index >= design.logos.length) delete next[key]; });
  return next;
}

/**
 * 프리셋 모달에서 고쳐 저장한 디자인을 지금 쓰는 사진 스냅숏에 반영한다 — 같은 디자인(ID)일 때만.
 * 직접 고친 텍스트 줄은 유지하고, 줄어든 로고 칸의 선택만 뺀다. 다른 디자인이면 그대로 돌려준다.
 */
export function refreshStripDesign(overrides: SlotOverrides, design: StripDesign): SlotOverrides {
  const current = resolveStripDesign(overrides);
  if ((overrides.designId ?? current.id) !== design.id || stripDesignKey(current) === stripDesignKey(design)) return overrides;
  const next: SlotOverrides = { ...overrides, design, designId: design.id };
  delete next.layout;
  LOGO_KEYS.forEach((key, index) => { if (index >= design.logos.length) delete next[key]; });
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

interface ResolvedLogo { slot: LogoSlot; side?: LogoSide }

function autoLogo(input: FrameInputs, source: StripLogoSource): ResolvedLogo {
  const order: readonly LogoSide[] = source === 'camera-first' ? ['camera', 'film'] : source === 'film-first' ? ['film', 'camera'] : [source];
  for (const item of order) {
    const preset = input[item];
    if (preset?.logoId) return { slot: { kind: 'image', logoId: preset.logoId, source: item }, side: item };
    if (preset?.brand) return { slot: { kind: 'text', text: preset.brand }, side: item };
  }
  return { slot: { kind: 'none' } };
}

function logoSlot(input: FrameInputs, source: StripLogoSource, override: LogoOverride | undefined): ResolvedLogo {
  if (!override) return autoLogo(input, source);
  if (override.kind !== 'source') return { slot: override };
  const logoId = override.source === 'camera' ? input.camera?.logoId : input.film?.logoId;
  return logoId ? { slot: { kind: 'image', logoId, source: override.source }, side: override.source } : { slot: { kind: 'none' } };
}

function sameLogo(a: LogoSlot, b: LogoSlot): boolean {
  if (a.kind === 'image' && b.kind === 'image') return a.logoId === b.logoId;
  if (a.kind === 'text' && b.kind === 'text') return a.text.trim() === b.text.trim();
  return false;
}
const OPPOSITE: Record<LogoSide, LogoSide> = { camera: 'film', film: 'camera' };

/**
 * 로고 칸 둘이 같은 로고(같은 logoId·같은 텍스트)로 풀리면, 자동 칸을 상대 칸 반대쪽 출처로만 다시 푼다.
 * 그래도 같거나 없으면 그 자동 칸은 없음(그리지 않음 — 자리·구분선 없음). 둘 다 직접 고른 로고면 그대로 둔다.
 */
function dedupeLogos(input: FrameInputs, resolved: ResolvedLogo[], manual: boolean[]): ResolvedLogo[] {
  if (resolved.length < 2 || !sameLogo(resolved[0].slot, resolved[1].slot)) return resolved;
  // 직접 고른 쪽은 존중하고 자동 칸을 고친다. 둘 다 자동이면 둘째 칸을 고친다
  const target = !manual[1] ? 1 : !manual[0] ? 0 : -1;
  if (target < 0) return resolved;
  const other = resolved[1 - target];
  const side = other.side ? OPPOSITE[other.side] : resolved[target].side ? OPPOSITE[resolved[target].side] : undefined;
  const retry = side ? autoLogo(input, side) : { slot: { kind: 'none' } as LogoSlot };
  const next = [...resolved];
  next[target] = retry.slot.kind === 'none' || sameLogo(retry.slot, other.slot) ? { slot: { kind: 'none' } } : retry;
  return next;
}

/** 사진 값과 디자인(overrides.design, 없으면 구버전 layout)으로 띠 칸을 만든다. */
export function deriveSlots(input: FrameInputs, overrides: SlotOverrides = {}): FrameSlots {
  const iso = clean(input.iso);
  const normalizedIso = iso ? formatIso(iso) : '';
  const settings = exposureSettingsText(input, overrides.exposureSpec);
  const photographer = clean(input.photographer);
  const date = clean(input.date).replaceAll('-', '.');
  const design = resolveStripDesign(overrides);
  const fields: Record<StripField, string> = {
    settings, photographer: photographer ? `Shot by ©${photographer}` : '', date,
    camera: input.camera ? [input.camera.brand, input.camera.model].filter(Boolean).join(' ') : overrides.exif?.camera?.trim() ?? '',
    lens: overrides.exif?.lens?.trim() || (input.camera?.lens ?? ''),
    film: input.film ? `${input.film.brand} ${input.film.name}`.trim() : overrides.exif?.film?.trim() ?? '',
    iso: normalizedIso,
  };
  const lines = {} as Record<TextSlot, LineParts>;
  const texts = {} as Record<TextSlot, string>;
  for (const slot of ['topLeft', 'bottomLeft', 'topRight', 'bottomRight'] as const) {
    const definition = design.lines[slot];
    const manual = overrides[slot] !== undefined;
    // 빈 값 요소는 처음부터 없는 것으로 친다
    const parts = manual ? [] : definition.items.flatMap((item) => fields[item.field] ? [{ field: item.field, text: fields[item.field], priority: item.priority }] : []);
    lines[slot] = { parts, separator: definition.separator, manual };
    texts[slot] = overrides[slot] ?? parts.map((part) => part.text).join(definition.separator);
  }
  const manual = design.logos.map((_, index) => overrides[LOGO_KEYS[index]] !== undefined);
  const resolved = dedupeLogos(input, design.logos.map((item, index) => logoSlot(input, item.source, overrides[LOGO_KEYS[index]])), manual);
  const logoSlots = resolved.map((item) => item.slot);
  const logos: LogoPart[] = design.logos.flatMap((item, index) => logoSlots[index].kind === 'none' ? [] : [{ key: LOGO_KEYS[index], priority: item.priority, manual: manual[index], ...(resolved[index].side ? { side: resolved[index].side } : {}) }]);
  return {
    ...texts,
    logo: logoSlots[0] ?? { kind: 'none' },
    ...(logoSlots.length > 1 ? { logo2: logoSlots[1] } : {}),
    parts: { lines, logos, logoCount: design.logos.length },
  };
}
