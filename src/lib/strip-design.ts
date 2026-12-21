import type { ProfileMode } from '@/lib/profile';
import type { TextSlot } from '@/lib/slots';

/** 띠 줄에 넣을 수 있는 값. */
export type StripField = 'settings' | 'photographer' | 'date' | 'camera' | 'lens' | 'film' | 'iso';
/** 1이 가장 중요(마지막까지 남음), 5가 가장 먼저 빠진다. */
export type StripPriority = 1 | 2 | 3 | 4 | 5;
export type StripSeparator = ' · ' | ' / ';
/**
 * 로고 칸의 출처. camera·film은 그 프리셋만 본다.
 * camera-first·film-first는 기존 '자동' 순서 — 앞쪽 프리셋에 로고 이미지나 브랜드가 없으면 다른 쪽으로 넘어간다.
 */
export type StripLogoSource = 'camera' | 'film' | 'camera-first' | 'film-first';

export interface StripItem { field: StripField; priority: StripPriority }
export interface StripLine { items: StripItem[]; separator: StripSeparator }
export interface StripLogoItem { source: StripLogoSource; priority: StripPriority }
export interface StripDesign {
  id: string;
  name: string;
  /** 줄 4개 고정 — 키는 직접 수정 키(topLeft 등)와 같다 */
  lines: Record<TextSlot, StripLine>;
  /** 가운데 로고 0~2개, 순서대로(사이에 구분선) */
  logos: StripLogoItem[];
}

export const STRIP_FIELDS: readonly StripField[] = ['settings', 'photographer', 'date', 'camera', 'lens', 'film', 'iso'];
export const STRIP_SEPARATORS: readonly StripSeparator[] = [' · ', ' / '];
export const STRIP_LOGO_SOURCES: readonly StripLogoSource[] = ['camera', 'film', 'camera-first', 'film-first'];
export const TEXT_SLOTS: readonly TextSlot[] = ['topLeft', 'bottomLeft', 'topRight', 'bottomRight'];
export const MAX_STRIP_LOGOS = 2;
export const MAX_LINE_ITEMS = 7;

const FIELD_LABELS: Record<StripField, { single: string; short: string }> = {
  settings: { single: '촬영 설정', short: '촬영 설정' },
  photographer: { single: '촬영자', short: '촬영자' },
  date: { single: '촬영 날짜', short: '날짜' },
  camera: { single: '카메라 기종', short: '카메라 기종' },
  lens: { single: '렌즈', short: '렌즈' },
  film: { single: '필름', short: '필름' },
  iso: { single: 'ISO', short: 'ISO' },
};
const SLOT_LABELS: Record<TextSlot, string> = { topLeft: '왼쪽 위 줄', bottomLeft: '왼쪽 아래 줄', topRight: '오른쪽 위 줄', bottomRight: '오른쪽 아래 줄' };

export function fieldLabel(field: StripField): string { return FIELD_LABELS[field].single; }

// 받침이 있으면 '과', 없으면(한글이 아닌 글자 포함) '와'
function withParticle(word: string): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return `${word}${code >= 0 && code < 11172 && code % 28 !== 0 ? '과' : '와'}`;
}

/** 편집기 칸 이름. 요소 하나면 그 이름, 둘이면 '촬영자와 날짜', 셋 이상이면 쉼표로. 빈 줄은 줄 위치. */
export function lineLabel(design: StripDesign, slot: TextSlot): string {
  const fields = design.lines[slot].items.map((item) => item.field);
  if (!fields.length) return SLOT_LABELS[slot];
  if (fields.length === 1) return FIELD_LABELS[fields[0]].single;
  const names = fields.map((field) => FIELD_LABELS[field].short);
  if (names.length === 2) return `${withParticle(names[0])} ${names[1]}`;
  return names.join(', ');
}

function line(items: [StripField, StripPriority][], separator: StripSeparator = ' · '): StripLine {
  return { items: items.map(([field, priority]) => ({ field, priority })), separator };
}

/** 구버전 사진의 slot_overrides.layout 값. 내장 디자인 ID와 같다. */
export type LegacyLayoutId = 'classic' | 'film' | 'camera' | 'photographer';

/** 내장 디자인 ID. 구버전 layout 4종 + 그 뒤에 추가한 내장(스냅숏으로만 저장돼 layout 호환 대상이 아니다). */
export type BuiltinDesignId = LegacyLayoutId | 'dual-logo' | 'digital';

/** 코드 내장 디자인(읽기 전용). 앞 4종은 이전 띠 구성 4종과 칸 내용이 같다. */
export const BUILTIN_STRIP_DESIGNS: Record<BuiltinDesignId, StripDesign> = {
  classic: {
    id: 'classic', name: '기본',
    lines: {
      topLeft: line([['settings', 1]]),
      bottomLeft: line([['photographer', 2], ['date', 3]]),
      topRight: line([['camera', 1]]),
      bottomRight: line([['lens', 4], ['film', 3]], ' / '),
    },
    logos: [{ source: 'camera-first', priority: 2 }],
  },
  film: {
    id: 'film', name: '필름 중심',
    lines: {
      topLeft: line([['film', 1]]),
      bottomLeft: line([['settings', 2]]),
      topRight: line([['camera', 2]]),
      bottomRight: line([['date', 3]]),
    },
    logos: [{ source: 'film-first', priority: 2 }],
  },
  camera: {
    id: 'camera', name: '카메라 중심',
    lines: {
      topLeft: line([['camera', 1]]),
      bottomLeft: line([['lens', 4]]),
      topRight: line([['settings', 1]]),
      bottomRight: line([['film', 3], ['date', 3]]),
    },
    logos: [{ source: 'camera-first', priority: 2 }],
  },
  photographer: {
    id: 'photographer', name: '촬영자 강조',
    lines: {
      topLeft: line([['photographer', 1]]),
      bottomLeft: line([['date', 3]]),
      topRight: line([['camera', 2]]),
      bottomRight: line([['film', 3], ['iso', 4]]),
    },
    logos: [{ source: 'camera-first', priority: 2 }],
  },
  // 기본과 같은 줄에 카메라·필름 로고를 함께. 좁으면 필름 로고가 먼저 빠진다
  'dual-logo': {
    id: 'dual-logo', name: '카메라·필름 로고',
    lines: {
      topLeft: line([['settings', 1]]),
      bottomLeft: line([['photographer', 2], ['date', 3]]),
      topRight: line([['camera', 1]]),
      bottomRight: line([['lens', 4], ['film', 3]], ' / '),
    },
    logos: [{ source: 'camera', priority: 2 }, { source: 'film', priority: 3 }],
  },
  // 디지털 모드 기본 — 기본과 같은 자리에 필름 대신 렌즈 뒤 필름 시뮬레이션(EXIF·직접 입력). 좁으면 필름 시뮬레이션이 렌즈보다 먼저 빠진다
  digital: {
    id: 'digital', name: '디지털',
    lines: {
      topLeft: line([['settings', 1]]),
      bottomLeft: line([['photographer', 2], ['date', 3]]),
      topRight: line([['camera', 1]]),
      bottomRight: line([['lens', 3], ['film', 4]], ' / '),
    },
    logos: [{ source: 'camera', priority: 2 }],
  },
};
/** 필름 모드 내장 목록(디지털 내장 제외 — 필름 모드 화면은 그대로). */
export const BUILTIN_STRIP_DESIGN_LIST: readonly StripDesign[] = Object.values(BUILTIN_STRIP_DESIGNS).filter((design) => design.id !== 'digital');
export const DEFAULT_STRIP_DESIGN = BUILTIN_STRIP_DESIGNS.classic;

/** 모드별 내장 목록 — 디지털 모드는 디지털 내장을 맨 앞에 더한다. */
export function builtinStripDesigns(mode: ProfileMode): readonly StripDesign[] {
  return mode === 'digital' ? [BUILTIN_STRIP_DESIGNS.digital, ...BUILTIN_STRIP_DESIGN_LIST] : BUILTIN_STRIP_DESIGN_LIST;
}
/** 모드별 새 편집의 기본 띠 구성. */
export function defaultStripDesign(mode: ProfileMode): StripDesign {
  return mode === 'digital' ? BUILTIN_STRIP_DESIGNS.digital : DEFAULT_STRIP_DESIGN;
}

/** 내장 디자인 ID인지(모드와 무관 — 디지털 내장도 읽기 전용이고 내 디자인으로 저장할 수 없다). */
export function isBuiltinDesignId(id: string): boolean {
  return Object.values(BUILTIN_STRIP_DESIGNS).some((design) => design.id === id);
}

/** 구버전 layout 값을 읽는다. 모르는 값은 기본. */
export function parseLegacyLayout(value: unknown): LegacyLayoutId {
  return value === 'film' || value === 'camera' || value === 'photographer' ? value : 'classic';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function parsePriority(value: unknown): StripPriority | null {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5 ? value : null;
}
function parseLine(value: unknown): StripLine | null {
  if (!isRecord(value) || !Array.isArray(value.items) || value.items.length > MAX_LINE_ITEMS) return null;
  const separator = STRIP_SEPARATORS.find((item) => item === value.separator);
  if (!separator) return null;
  const items: StripItem[] = [];
  for (const item of value.items) {
    if (!isRecord(item)) return null;
    const field = STRIP_FIELDS.find((candidate) => candidate === item.field);
    const priority = parsePriority(item.priority);
    if (!field || !priority) return null;
    items.push({ field, priority });
  }
  return { items, separator };
}

/** 저장값(스냅숏·DB 행·백업)을 디자인으로 읽는다. 하나라도 모르는 값·깨진 값이 있으면 null. 모르는 속성은 버린다. */
export function parseStripDesign(value: unknown): StripDesign | null {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id.trim() || typeof value.name !== 'string') return null;
  if (!isRecord(value.lines) || !Array.isArray(value.logos) || value.logos.length > MAX_STRIP_LOGOS) return null;
  const lines = {} as Record<TextSlot, StripLine>;
  for (const slot of TEXT_SLOTS) {
    const parsed = parseLine(value.lines[slot]);
    if (!parsed) return null;
    lines[slot] = parsed;
  }
  const logos: StripLogoItem[] = [];
  for (const logo of value.logos) {
    if (!isRecord(logo)) return null;
    const source = STRIP_LOGO_SOURCES.find((candidate) => candidate === logo.source);
    const priority = parsePriority(logo.priority);
    if (!source || !priority) return null;
    logos.push({ source, priority });
  }
  return { id: value.id, name: value.name, lines, logos };
}

/**
 * 사진의 디자인을 정한다: 스냅숏(design)이 올바르면 그것, 아니면 구버전 layout ID의 내장 디자인, 둘 다 없으면 기본.
 * 깨진 스냅숏도 기본(또는 layout)으로 돌아간다.
 */
export function resolveStripDesign(overrides: { design?: unknown; layout?: unknown }): StripDesign {
  if (overrides.design !== undefined) {
    const parsed = parseStripDesign(overrides.design);
    if (parsed) return parsed;
  }
  return BUILTIN_STRIP_DESIGNS[parseLegacyLayout(overrides.layout)];
}

/** 미저장 변경 비교용 문자열 키 — 파싱 결과는 키 순서가 고정이라 JSON이 곧 정규형이다. */
export function stripDesignKey(design: StripDesign): string {
  return JSON.stringify(parseStripDesign(design) ?? DEFAULT_STRIP_DESIGN);
}

export interface StripDesignChoice { value: string; label: string; design: StripDesign }
const LATEST_PREFIX = 'latest:';
/**
 * 편집기 '띠 구성' 선택지 — 내장 디자인 + 내 디자인. 사진에 남은 스냅숏이 같은 ID 내 디자인의 지금 내용과 다르면
 * 스냅숏은 '<이름> (저장된 버전)'으로, 최신본은 '<이름>'으로 따로 둔다. 프리셋이 지워진 스냅숏도 선택지로 남긴다.
 * 선택 값은 디자인 ID(스냅숏)와 'latest:<ID>'(최신본)라 겹치지 않는다.
 */
export function stripDesignChoices(current: StripDesign, mine: readonly StripDesign[], mode: ProfileMode = 'film'): StripDesignChoice[] {
  const name = (design: StripDesign) => design.name || '이름 없는 디자인';
  const choices: StripDesignChoice[] = [];
  for (const design of [...builtinStripDesigns(mode), ...mine]) {
    if (design.id === current.id && stripDesignKey(design) !== stripDesignKey(current)) {
      choices.push({ value: current.id, label: `${name(current)} (저장된 버전)`, design: current });
      choices.push({ value: `${LATEST_PREFIX}${design.id}`, label: name(design), design });
    } else choices.push({ value: design.id, label: name(design), design });
  }
  if (!choices.some((choice) => choice.value === current.id)) choices.push({ value: current.id, label: name(current), design: current });
  return choices;
}
