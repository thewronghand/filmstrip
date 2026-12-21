// EXIF 자동 채움의 순수 로직 — 읽은 EXIF를 편집기 칸 값으로 바꾸고, 사용자가 고친 칸과 합친다.
// 실제 파일 읽기(exifr 지연 로드)는 exif-read.ts. 여기는 브라우저 없이 테스트한다.
import type { AlbumInputs } from '@/lib/album';
import type { Camera } from '@/lib/models';
import type { ExifText, SlotOverrides } from '@/lib/slots';

/** 사진마다 EXIF로 채우는 편집기 칸 */
export type ExifField = 'date' | 'iso' | 'aperture' | 'shutter';
export const EXIF_FIELDS: readonly ExifField[] = ['date', 'iso', 'aperture', 'shutter'];
/** 이번 편집에서 사용자가 손으로 고친 칸(카메라 선택 포함) — 고친 칸은 EXIF로 덮어쓰지 않는다 */
export type TouchedField = ExifField | 'camera';
export type TouchedFields = ReadonlySet<TouchedField>;

/** 편집기 칸 형식으로 바꾼 한 장의 EXIF. 없는 값은 키가 없다. */
export interface PhotoExif {
  date?: string;
  iso?: string;
  aperture?: string;
  shutter?: string;
  make?: string;
  model?: string;
  lens?: string;
  /** 후지 필름 시뮬레이션 이름 */
  film?: string;
}

/** exifr가 돌려주는 값 중 쓰는 것만(알 수 없는 값은 버린다) */
export interface RawExif {
  DateTimeOriginal?: unknown;
  CreateDate?: unknown;
  ISO?: unknown;
  FNumber?: unknown;
  ExposureTime?: unknown;
  Make?: unknown;
  Model?: unknown;
  LensModel?: unknown;
  makerNote?: unknown;
}

function finite(value: unknown): number | undefined {
  const number = Array.isArray(value) || ArrayBuffer.isView(value) ? (value as ArrayLike<unknown>)[0] : value;
  return typeof number === 'number' && Number.isFinite(number) && number > 0 ? number : undefined;
}
function text(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.replace(/\0/g, '').trim();
  return trimmed || undefined;
}
// 소수 한 자리까지, 끝의 0은 뺀다(2 → '2', 0.5 → '0.5', 1.3 → '1.3')
function decimal(value: number): string { return String(Math.round(value * 10) / 10); }
function pad(value: number): string { return String(value).padStart(2, '0'); }

/** 조리개 — 숫자만(띠에서 `F` 붙임): 5.6 → '5.6', 8 → '8' */
export function exifAperture(value: unknown): string | undefined {
  const number = finite(value);
  return number === undefined ? undefined : decimal(number);
}

/** 셔터 — 띠에서 `s` 붙임. ExifTool처럼 0.25초 이하는 1/n, 그보다 길면 초: 0.002 → '1/500', 0.5 → '0.5', 2 → '2' */
export function exifShutter(value: unknown): string | undefined {
  const seconds = finite(value);
  if (seconds === undefined) return undefined;
  return seconds <= 0.25001 ? `1/${Math.round(1 / seconds)}` : decimal(seconds);
}

export function exifIso(value: unknown): string | undefined {
  const number = finite(value);
  return number === undefined ? undefined : String(Math.round(number));
}

/** 촬영 일시 → 'YYYY-MM-DD'. 문자열('2024:05:01 12:00:00')이면 사진의 현지 날짜 그대로(읽을 때 reviveValues:false), Date면 로컬 날짜(예비) — UTC로 바꾸지 않는다 */
export function exifDate(value: unknown): string | undefined {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return undefined;
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  const match = typeof value === 'string' ? /^(\d{4})[:-](\d{2})[:-](\d{2})/.exec(value.trim()) : null;
  if (!match || match[1] === '0000' || match[2] === '00' || match[3] === '00') return undefined;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

// 제조사 표기 정리 — EXIF Make는 회사 이름이라 띠·프리셋에 쓰는 브랜드로 바꾼다
const BRANDS: readonly [RegExp, string][] = [
  [/^fujifilm\b|^fuji\s*photo/i, 'Fujifilm'],
  [/^nikon\b/i, 'Nikon'],
  [/^canon\b/i, 'Canon'],
  [/^sony\b/i, 'Sony'],
  [/^om\s*digital/i, 'OM System'],
  [/^olympus\b/i, 'Olympus'],
  [/^ricoh\b/i, 'Ricoh'],
  [/^pentax\b|^asahi/i, 'Pentax'],
  [/^leica\b/i, 'Leica'],
  [/^panasonic\b/i, 'Panasonic'],
  [/^samsung\b/i, 'Samsung'],
  [/^apple\b/i, 'Apple'],
  [/^google\b/i, 'Google'],
  [/^hasselblad\b/i, 'Hasselblad'],
  [/^sigma\b/i, 'Sigma'],
];

/** 'NIKON CORPORATION' → 'Nikon', 'FUJIFILM' → 'Fujifilm'. 모르는 회사는 법인 꼬리만 떼고 그대로 둔다 */
export function normalizeBrand(make: string): string {
  const value = make.trim();
  const known = BRANDS.find(([pattern]) => pattern.test(value));
  if (known) return known[1];
  return value.replace(/[,\s]+(corporation|corp\.?|co\.?,?\s*ltd\.?|ltd\.?|inc\.?|gmbh|ag)$/i, '').trim();
}

/** 기종에서 앞에 붙은 브랜드를 뗀다: ('Canon', 'Canon EOS R6') → 'EOS R6', ('Nikon', 'NIKON Z 6') → 'Z 6' */
export function normalizeModel(brand: string, model: string): string {
  const value = model.trim();
  return brand && value.toLowerCase().startsWith(`${brand.toLowerCase()} `) ? value.slice(brand.length).trim() : value;
}

/**
 * 후지 MakerNote(필름 시뮬레이션). 형식: 'FUJIFILM' 8바이트 + IFD 오프셋(4바이트, 리틀엔디언),
 * IFD는 항상 리틀엔디언이고 오프셋은 MakerNote 시작 기준이다.
 * 값 표는 ExifTool FujiFilm 태그 문서 — FilmMode(0x1401), 흑백은 Saturation(0x1003).
 */
const FILM_MODES: Readonly<Record<number, string>> = {
  0x000: 'Provia/Standard',
  0x120: 'Astia/Soft',
  0x200: 'Velvia/Vivid',
  0x400: 'Velvia/Vivid',
  0x500: 'Pro Neg. Std',
  0x501: 'Pro Neg. Hi',
  0x600: 'Classic Chrome',
  0x700: 'Eterna/Cinema',
  0x800: 'Classic Negative',
  0x900: 'Eterna Bleach Bypass',
  0xa00: 'Nostalgic Neg',
  0xb00: 'Reala Ace',
};
const MONOCHROME_MODES: Readonly<Record<number, string>> = {
  0x300: 'Monochrome',
  0x301: 'Monochrome+R',
  0x302: 'Monochrome+Ye',
  0x303: 'Monochrome+G',
  0x310: 'Sepia',
  0x500: 'Acros',
  0x501: 'Acros+R',
  0x502: 'Acros+Ye',
  0x503: 'Acros+G',
};
const FUJI_HEADER = 'FUJIFILM';
const TAG_SATURATION = 0x1003;
const TAG_FILM_MODE = 0x1401;
const TYPE_SHORT = 3;

function fujiShortTags(note: Uint8Array): Map<number, number> {
  const tags = new Map<number, number>();
  if (note.length < 14 || String.fromCharCode(...note.subarray(0, 8)) !== FUJI_HEADER) return tags;
  const view = new DataView(note.buffer, note.byteOffset, note.byteLength);
  const ifd = view.getUint32(8, true);
  if (ifd + 2 > note.length) return tags;
  const count = view.getUint16(ifd, true);
  for (let index = 0; index < count; index++) {
    const entry = ifd + 2 + index * 12;
    if (entry + 12 > note.length) break;
    const tag = view.getUint16(entry, true);
    // 한 개짜리 int16u만 — 값이 엔트리 안에 들어 있다
    if (view.getUint16(entry + 2, true) === TYPE_SHORT && view.getUint32(entry + 4, true) === 1) tags.set(tag, view.getUint16(entry + 8, true));
  }
  return tags;
}

/** 후지 MakerNote에서 필름 시뮬레이션 이름. 후지가 아니거나 표에 없는 값이면 undefined(추측하지 않는다) */
export function fujiFilmSimulation(makerNote: unknown): string | undefined {
  if (!(makerNote instanceof Uint8Array)) return undefined;
  const tags = fujiShortTags(makerNote);
  const saturation = tags.get(TAG_SATURATION);
  if (saturation !== undefined && MONOCHROME_MODES[saturation]) return MONOCHROME_MODES[saturation];
  const mode = tags.get(TAG_FILM_MODE);
  return mode === undefined ? undefined : FILM_MODES[mode];
}

/**
 * exifr 결과 → 편집기 칸 값. 카메라로 찍은 사진(셔터나 조리개 값이 있음)만 쓴다 —
 * 필름 스캔본도 스캐너(Noritsu·Frontier·Epson·Lightroom)가 제조사·기종·날짜를 남기므로, 노출 값이 없으면 EXIF 전체를 무시한다.
 */
export function mapExif(raw: RawExif | null | undefined): PhotoExif | undefined {
  if (!raw || (exifShutter(raw.ExposureTime) === undefined && exifAperture(raw.FNumber) === undefined)) return undefined;
  const make = text(raw.Make);
  const brand = make ? normalizeBrand(make) : undefined;
  const model = text(raw.Model);
  const result: PhotoExif = {
    date: exifDate(raw.DateTimeOriginal) ?? exifDate(raw.CreateDate),
    iso: exifIso(raw.ISO),
    aperture: exifAperture(raw.FNumber),
    shutter: exifShutter(raw.ExposureTime),
    make: brand,
    model: model ? normalizeModel(brand ?? '', model) : undefined,
    lens: text(raw.LensModel),
    film: brand === 'Fujifilm' ? fujiFilmSimulation(raw.makerNote) : undefined,
  };
  const entries = Object.entries(result).filter(([, value]) => value !== undefined);
  return entries.length ? Object.fromEntries(entries) as PhotoExif : undefined;
}

function matchKey(value: string): string { return value.toLowerCase().replace(/[^a-z0-9]/g, ''); }

/** EXIF 브랜드·기종과 같은 카메라 프리셋(대소문자·공백·하이픈·브랜드 접두사 무시) */
export function matchCameraPreset(cameras: readonly Camera[], exif: PhotoExif | undefined): Camera | undefined {
  if (!exif?.make || !exif.model) return undefined;
  const brand = matchKey(exif.make);
  const model = matchKey(normalizeModel(exif.make, exif.model));
  if (!brand || !model) return undefined;
  return cameras.find((camera) => {
    const presetBrand = normalizeBrand(camera.brand);
    return matchKey(presetBrand) === brand && matchKey(normalizeModel(presetBrand, camera.model)) === model;
  });
}

/** 저장값 등 알 수 없는 값을 EXIF 텍스트로 읽는다. 쓸 값이 없으면 undefined */
export function parseExifText(value: unknown): ExifText | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { camera, lens, film } = value as { camera?: unknown; lens?: unknown; film?: unknown };
  const result: ExifText = { ...(text(camera) ? { camera: text(camera) } : {}), ...(text(lens) ? { lens: text(lens) } : {}), ...(text(film) ? { film: text(film) } : {}) };
  return result.camera || result.lens || result.film ? result : undefined;
}

/**
 * 한 장의 입력값 — 사용자가 고친 칸은 편집기 값(전체 공통), 아니면 그 장의 EXIF, EXIF도 없으면 편집기 값.
 * 카메라: 손으로 고르지 않았으면 장마다 그 장의 EXIF와 맞는 프리셋(없으면 프리셋 없이 EXIF 기종 텍스트).
 * 손으로 골랐으면 모든 장에 그 카메라 — EXIF 기종 텍스트는 쓰지 않고, 프리셋에 렌즈가 있으면 프리셋 렌즈가 EXIF 렌즈보다 우선.
 * 기종·렌즈·필름 시뮬레이션은 overrides.exif로 넣는다(EXIF가 없는 장은 편집기 값 그대로).
 */
export function photoInputs(common: AlbumInputs, touched: TouchedFields, exif: PhotoExif | undefined, cameras: readonly Camera[] = []): AlbumInputs {
  if (!exif) return common;
  const next = { ...common };
  for (const field of EXIF_FIELDS) {
    const value = exif[field];
    if (!touched.has(field) && value !== undefined) next[field] = value;
  }
  const manualCamera = touched.has('camera');
  if (!manualCamera) next.cameraId = matchCameraPreset(cameras, exif)?.id ?? 'none';
  const presetLens = manualCamera ? cameras.find((camera) => camera.id === common.cameraId)?.lens.trim() : '';
  const exifText = parseExifText({
    camera: manualCamera ? '' : [exif.make, exif.model].filter(Boolean).join(' '),
    lens: presetLens ? '' : exif.lens,
    film: exif.film,
  });
  const overrides = withoutExifText(common.overrides);
  next.overrides = exifText ? { ...overrides, exif: exifText } : overrides;
  return next;
}

/** 새 사진을 고르면 이전 사진의 기종·렌즈·필름 시뮬레이션(사진 사실)은 공통 값에서 뺀다 */
export function withoutExifText(overrides: SlotOverrides): SlotOverrides {
  if (!overrides.exif) return overrides;
  const next = { ...overrides };
  delete next.exif;
  return next;
}

/**
 * 저장하지 않은 편집 비교용 — 사용자가 고친 칸 중 EXIF가 있는 장이 있어 결과가 달라지는 칸만.
 * EXIF 없는 사진(필름 스캔본·앨범에서 연 사진)은 빈 문자열이라 비교가 이전과 같다.
 */
export function touchedExifKey(touched: TouchedFields, exifs: readonly (PhotoExif | undefined)[]): string {
  const fields = EXIF_FIELDS.filter((field) => touched.has(field) && exifs.some((exif) => exif?.[field] !== undefined));
  // 카메라를 손으로 고르면 EXIF 사진의 카메라 결정 방식이 바뀐다
  return [...fields, ...(touched.has('camera') && exifs.some(Boolean) ? ['camera'] : [])].join(',');
}

/** 새 묶음에 EXIF 사진이 있으면 EXIF 칸(날짜·ISO·조리개·셔터)의 '고침' 표시를 지워 장마다 자기 EXIF를 쓰게 한다. 카메라 선택은 유지 */
export function touchedForNewBatch(touched: TouchedFields, exifs: readonly (PhotoExif | undefined)[]): TouchedFields {
  if (!exifs.some(Boolean)) return touched;
  return new Set([...touched].filter((field) => field === 'camera'));
}
