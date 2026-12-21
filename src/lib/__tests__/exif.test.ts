import { describe, expect, it } from 'vitest';
import { parse } from 'exifr/dist/lite.esm.mjs';
import type { AlbumInputs } from '@/lib/album';
import { normalizeSlotOverrides } from '@/lib/album';
import { editorSnapshot, hasUnsavedEdits } from '@/lib/album-gallery';
import { exifAperture, exifDate, exifIso, exifShutter, fujiFilmSimulation, mapExif, matchCameraPreset, normalizeBrand, normalizeModel, photoInputs, touchedExifKey, touchedForNewBatch, withoutExifText, type PhotoExif, type TouchedField } from '@/lib/exif';
import { EXIF_READ_OPTIONS } from '@/lib/exif-read';
import type { Camera } from '@/lib/models';
import { deriveSlots } from '@/lib/slots';

// --- 작은 바이너리 픽스처: 리틀엔디언 TIFF IFD와 후지 MakerNote ---
type Entry = [tag: number, type: number, count: number, value: Uint8Array];
function ifd(entries: Entry[], start: number): Uint8Array {
  const head = new Uint8Array(2 + entries.length * 12 + 4);
  const view = new DataView(head.buffer);
  view.setUint16(0, entries.length, true);
  let dataOffset = start + head.length;
  const data: Uint8Array[] = [];
  entries.forEach(([tag, type, count, value], index) => {
    const at = 2 + index * 12;
    view.setUint16(at, tag, true); view.setUint16(at + 2, type, true); view.setUint32(at + 4, count, true);
    if (value.length <= 4) head.set(value, at + 8);
    else { view.setUint32(at + 8, dataOffset, true); data.push(value); dataOffset += value.length; }
  });
  const out = new Uint8Array(dataOffset - start);
  out.set(head);
  let position = head.length;
  for (const chunk of data) { out.set(chunk, position); position += chunk.length; }
  return out;
}
const ascii = (value: string) => new TextEncoder().encode(`${value}\0`);
const u16 = (value: number) => { const out = new Uint8Array(2); new DataView(out.buffer).setUint16(0, value, true); return out; };
const u32 = (value: number) => { const out = new Uint8Array(4); new DataView(out.buffer).setUint32(0, value, true); return out; };
const rational = (n: number, d: number) => { const out = new Uint8Array(8); const view = new DataView(out.buffer); view.setUint32(0, n, true); view.setUint32(4, d, true); return out; };

function fujiNote(tags: { filmMode?: number; saturation?: number }): Uint8Array {
  const entries: Entry[] = [];
  if (tags.saturation !== undefined) entries.push([0x1003, 3, 1, u16(tags.saturation)]);
  if (tags.filmMode !== undefined) entries.push([0x1401, 3, 1, u16(tags.filmMode)]);
  const body = ifd(entries, 12);
  const note = new Uint8Array(12 + body.length);
  note.set(new TextEncoder().encode('FUJIFILM'));
  new DataView(note.buffer).setUint32(8, 12, true);
  note.set(body, 12);
  return note;
}

function jpegWithExif(note?: Uint8Array): ArrayBuffer {
  const make = ascii('FUJIFILM'); const model = ascii('X-T5');
  const ifd0Entries = (exifOffset: number): Entry[] => [[0x010f, 2, make.length, make], [0x0110, 2, model.length, model], [0x8769, 4, 1, u32(exifOffset)]];
  const exifOffset = 8 + ifd(ifd0Entries(0), 8).length;
  const ifd0 = ifd(ifd0Entries(exifOffset), 8);
  const lens = ascii('XF23mmF2 R WR');
  const exifEntries: Entry[] = [[0x829a, 5, 1, rational(1, 500)], [0x829d, 5, 1, rational(56, 10)], [0x8827, 3, 1, u16(400)], [0x9003, 2, 20, ascii('2024:05:01 23:45:00')], [0xa434, 2, lens.length, lens]];
  if (note) exifEntries.push([0x927c, 7, note.length, note]);
  exifEntries.sort((a, b) => a[0] - b[0]);
  const exif = ifd(exifEntries, exifOffset);
  const tiff = new Uint8Array(exifOffset + exif.length);
  tiff.set([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0]); tiff.set(ifd0, 8); tiff.set(exif, exifOffset);
  const payload = new Uint8Array(6 + tiff.length);
  payload.set(new TextEncoder().encode('Exif\0\0')); payload.set(tiff, 6);
  const length = payload.length + 2;
  const out = new Uint8Array(6 + payload.length + 2);
  out.set([0xff, 0xd8, 0xff, 0xe1, length >> 8, length & 255]); out.set(payload, 6); out.set([0xff, 0xd9], 6 + payload.length);
  return out.buffer;
}

describe('EXIF 값 → 편집기 칸', () => {
  it('셔터는 0.25초 이하면 1/n, 길면 초', () => {
    expect(exifShutter(0.002)).toBe('1/500');
    expect(exifShutter(1 / 125)).toBe('1/125');
    expect(exifShutter(1 / 3)).toBe('0.3');
    expect(exifShutter(0.25)).toBe('1/4');
    expect(exifShutter(0.5)).toBe('0.5');
    expect(exifShutter(2)).toBe('2');
    expect(exifShutter(1.3)).toBe('1.3');
    expect(exifShutter(0)).toBeUndefined();
    expect(exifShutter('1/500')).toBeUndefined();
  });
  it('조리개는 숫자만(띠가 F를 붙인다), ISO는 정수', () => {
    expect(exifAperture(5.6)).toBe('5.6');
    expect(exifAperture(8)).toBe('8');
    expect(exifAperture(1.4)).toBe('1.4');
    expect(exifAperture(2.799999)).toBe('2.8');
    expect(exifIso(400)).toBe('400');
    expect(exifIso([3200, 0])).toBe('3200');
    expect(exifIso(undefined)).toBeUndefined();
  });
  it('날짜는 EXIF 문자열의 날짜 그대로, Date는 로컬 날짜', () => {
    expect(exifDate('2024:05:01 23:45:00')).toBe('2024-05-01');
    expect(exifDate(new Date(2024, 4, 1, 23, 45))).toBe('2024-05-01');
    expect(exifDate('0000:00:00 00:00:00')).toBeUndefined();
    // 한국 시간 새벽 1시 촬영도 전날(UTC)로 밀리지 않는다
    expect(exifDate('2026:12:19 01:00:00')).toBe('2026-12-19');
    expect(exifDate(new Date(Number.NaN))).toBeUndefined();
  });
  it('mapExif는 쓸 값이 없으면 undefined(필름 스캔본)', () => {
    expect(mapExif(undefined)).toBeUndefined();
    expect(mapExif({})).toBeUndefined();
    expect(mapExif({ Make: '  ', ExposureTime: 0 })).toBeUndefined();
  });
  it('노출 값이 없는 EXIF(스캐너가 남긴 것)는 통째로 무시한다', () => {
    // Frontier 스캐너 스캔본 같은 EXIF — 제조사·기종·날짜만 있다
    expect(mapExif({ Make: 'FUJI PHOTO FILM CO., LTD.', Model: 'SP-3000', DateTimeOriginal: '2026:11:30 10:00:00', CreateDate: '2026:11:30 10:00:00' })).toBeUndefined();
    expect(mapExif({ Make: 'NORITSU KOKI', Model: 'EZ Controller', ISO: 100 })).toBeUndefined();
    expect(mapExif({ Make: 'Canon', Model: 'EOS R6', FNumber: 2.8 })).toMatchObject({ make: 'Canon', aperture: '2.8' });
  });
  it('mapExif는 칸 형식으로 바꾸고 날짜가 없으면 CreateDate를 쓴다', () => {
    expect(mapExif({ CreateDate: '2023:12:31 10:00:00', ISO: 100, FNumber: 2, ExposureTime: 1 / 1000, Make: 'NIKON CORPORATION', Model: 'NIKON Z 6', LensModel: 'NIKKOR Z 24-70mm f/4 S' })).toEqual({
      date: '2023-12-31', iso: '100', aperture: '2', shutter: '1/1000', make: 'Nikon', model: 'Z 6', lens: 'NIKKOR Z 24-70mm f/4 S',
    });
  });
  it('띠에는 기존 형식(F·s 접미사)으로 그려진다', () => {
    const exif = mapExif({ ISO: 200, FNumber: 5.6, ExposureTime: 0.002 });
    const slots = deriveSlots({ date: '', iso: exif?.iso ?? '', aperture: exif?.aperture ?? '', shutter: exif?.shutter ?? '', photographer: '' });
    expect(slots.topLeft).toBe('ISO200 F5.6 1/500s');
  });
});

describe('제조사·기종 정리와 프리셋 연결', () => {
  it('제조사 이름을 브랜드로', () => {
    expect(normalizeBrand('FUJIFILM')).toBe('Fujifilm');
    expect(normalizeBrand('NIKON CORPORATION')).toBe('Nikon');
    expect(normalizeBrand('Canon')).toBe('Canon');
    expect(normalizeBrand('SONY')).toBe('Sony');
    expect(normalizeBrand('RICOH IMAGING COMPANY, LTD.')).toBe('Ricoh');
    expect(normalizeBrand('OM Digital Solutions')).toBe('OM System');
    expect(normalizeBrand('Acme Corporation')).toBe('Acme');
  });
  it('기종 앞의 브랜드를 뗀다', () => {
    expect(normalizeModel('Canon', 'Canon EOS R6')).toBe('EOS R6');
    expect(normalizeModel('Nikon', 'NIKON Z 6')).toBe('Z 6');
    expect(normalizeModel('Fujifilm', 'X-T5')).toBe('X-T5');
  });
  const cameras: Camera[] = [
    { id: 'samurai', brand: 'Kyocera', model: 'Samurai', lens: '' },
    { id: 'xt5', brand: 'FUJIFILM', model: 'XT5', lens: '' },
    { id: 'r6', brand: 'Canon', model: 'Canon EOS R6', lens: '' },
    { id: 'z6', brand: 'Nikon', model: 'Z 6', lens: '' },
  ];
  it('대소문자·하이픈·브랜드 접두사를 무시하고 맞춘다', () => {
    expect(matchCameraPreset(cameras, mapExif({ Make: 'FUJIFILM', Model: 'X-T5', ExposureTime: 0.01 }))?.id).toBe('xt5');
    expect(matchCameraPreset(cameras, mapExif({ Make: 'Canon', Model: 'Canon EOS R6', ExposureTime: 0.01 }))?.id).toBe('r6');
    expect(matchCameraPreset(cameras, mapExif({ Make: 'NIKON CORPORATION', Model: 'NIKON Z 6', ExposureTime: 0.01 }))?.id).toBe('z6');
  });
  it('브랜드가 다르거나 기종이 없으면 맞추지 않는다', () => {
    expect(matchCameraPreset(cameras, mapExif({ Make: 'Sony', Model: 'X-T5', ExposureTime: 0.01 }))).toBeUndefined();
    expect(matchCameraPreset(cameras, mapExif({ Make: 'FUJIFILM', ExposureTime: 0.01 }))).toBeUndefined();
    expect(matchCameraPreset(cameras, undefined)).toBeUndefined();
  });
});

describe('후지 필름 시뮬레이션', () => {
  it('FilmMode 표(ExifTool)의 값만 이름으로 바꾼다', () => {
    expect(fujiFilmSimulation(fujiNote({ filmMode: 0x000, saturation: 0 }))).toBe('Provia/Standard');
    expect(fujiFilmSimulation(fujiNote({ filmMode: 0x200 }))).toBe('Velvia/Vivid');
    expect(fujiFilmSimulation(fujiNote({ filmMode: 0x120 }))).toBe('Astia/Soft');
    expect(fujiFilmSimulation(fujiNote({ filmMode: 0x600 }))).toBe('Classic Chrome');
    expect(fujiFilmSimulation(fujiNote({ filmMode: 0x501 }))).toBe('Pro Neg. Hi');
    expect(fujiFilmSimulation(fujiNote({ filmMode: 0x500 }))).toBe('Pro Neg. Std');
    expect(fujiFilmSimulation(fujiNote({ filmMode: 0x800 }))).toBe('Classic Negative');
    expect(fujiFilmSimulation(fujiNote({ filmMode: 0xa00 }))).toBe('Nostalgic Neg');
    expect(fujiFilmSimulation(fujiNote({ filmMode: 0x700 }))).toBe('Eterna/Cinema');
    expect(fujiFilmSimulation(fujiNote({ filmMode: 0x900 }))).toBe('Eterna Bleach Bypass');
    expect(fujiFilmSimulation(fujiNote({ filmMode: 0xb00 }))).toBe('Reala Ace');
  });
  it('흑백은 Saturation 값으로(필터 포함)', () => {
    expect(fujiFilmSimulation(fujiNote({ saturation: 0x500 }))).toBe('Acros');
    expect(fujiFilmSimulation(fujiNote({ saturation: 0x501 }))).toBe('Acros+R');
    expect(fujiFilmSimulation(fujiNote({ saturation: 0x302 }))).toBe('Monochrome+Ye');
    expect(fujiFilmSimulation(fujiNote({ saturation: 0x300 }))).toBe('Monochrome');
    expect(fujiFilmSimulation(fujiNote({ saturation: 0x310 }))).toBe('Sepia');
  });
  it('모르는 값·후지가 아닌 MakerNote는 비운다', () => {
    expect(fujiFilmSimulation(fujiNote({ filmMode: 0x100 }))).toBeUndefined();
    expect(fujiFilmSimulation(new TextEncoder().encode('Nikon\0\x02\x10\0\0'))).toBeUndefined();
    expect(fujiFilmSimulation(new Uint8Array(4))).toBeUndefined();
    expect(fujiFilmSimulation(undefined)).toBeUndefined();
  });
  it('실제 후지 X-E5 사진의 EXIF 값(픽스처)', () => {
    const makerNote = fujiNote({ filmMode: 0x800, saturation: 0 });
    expect(mapExif({ Make: 'FUJIFILM', Model: 'X-E5', LensModel: 'XF35mmF1.4 R', DateTimeOriginal: '2026:12:19 16:12:34', ISO: 400, FNumber: 4, ExposureTime: 0.01, makerNote })).toEqual({
      date: '2026-12-19', iso: '400', aperture: '4', shutter: '1/100', make: 'Fujifilm', model: 'X-E5', lens: 'XF35mmF1.4 R', film: 'Classic Negative',
    });
  });
  it('후지가 아닌 카메라는 MakerNote를 해석하지 않는다', () => {
    expect(mapExif({ Make: 'Canon', Model: 'EOS R6', FNumber: 2, makerNote: fujiNote({ filmMode: 0x600 }) })?.film).toBeUndefined();
  });
  it('exifr로 JPEG를 읽어 칸 값과 필름 시뮬레이션을 얻는다', async () => {
    const raw: unknown = await parse(jpegWithExif(fujiNote({ filmMode: 0x600, saturation: 0 })), EXIF_READ_OPTIONS);
    expect(mapExif(raw as Parameters<typeof mapExif>[0])).toEqual({
      date: '2024-05-01', iso: '400', aperture: '5.6', shutter: '1/500', make: 'Fujifilm', model: 'X-T5', lens: 'XF23mmF2 R WR', film: 'Classic Chrome',
    });
  });
});

const common: AlbumInputs = { date: '2026-12-21', cameraId: 'none', filmId: 'none', iso: '', aperture: '', shutter: '', photographer: '나', overrides: {} };
const exifA: PhotoExif = { date: '2024-05-01', iso: '400', aperture: '5.6', shutter: '1/500', lens: 'XF23mmF2 R WR', film: 'Classic Chrome' };
const exifB: PhotoExif = { date: '2024-05-02', iso: '3200', aperture: '1.4', shutter: '1/60' };
const none = new Set<TouchedField>();

describe('EXIF와 손으로 고친 칸의 우선순위', () => {
  it('한 장: 안 고친 칸은 EXIF로 채운다', () => {
    const result = photoInputs(common, none, exifA);
    expect(result).toMatchObject({ date: '2024-05-01', iso: '400', aperture: '5.6', shutter: '1/500', photographer: '나' });
    expect(result.overrides.exif).toEqual({ lens: 'XF23mmF2 R WR', film: 'Classic Chrome' });
    expect(photoInputs(common, none, { make: 'Fujifilm', model: 'X-E5' }).overrides.exif).toEqual({ camera: 'Fujifilm X-E5' });
  });
  it('한 장: 손으로 고친 칸은 EXIF로 덮지 않는다', () => {
    const result = photoInputs({ ...common, iso: '800', date: '' }, new Set<TouchedField>(['iso', 'date']), exifA);
    expect(result).toMatchObject({ date: '', iso: '800', aperture: '5.6', shutter: '1/500' });
  });
  it('여러 장: 장마다 자기 EXIF, 고친 칸은 모든 장에 공통', () => {
    const touched = new Set<TouchedField>(['shutter']);
    const edited = { ...common, shutter: '1/250' };
    const [a, b] = [photoInputs(edited, touched, exifA), photoInputs(edited, touched, exifB)];
    expect([a.iso, a.aperture, a.date, a.shutter]).toEqual(['400', '5.6', '2024-05-01', '1/250']);
    expect([b.iso, b.aperture, b.date, b.shutter]).toEqual(['3200', '1.4', '2024-05-02', '1/250']);
    expect(b.overrides.exif).toBeUndefined();
  });
  it('EXIF 없는 장(필름 스캔본)은 편집기 값 그대로 — 같은 객체', () => {
    const film = { ...common, iso: '200', aperture: '8' };
    expect(photoInputs(film, none, undefined)).toBe(film);
    expect(photoInputs(film, new Set<TouchedField>(['iso']), undefined)).toBe(film);
  });
  it('EXIF에 없는 칸은 편집기 값', () => {
    expect(photoInputs({ ...common, aperture: '8' }, none, { iso: '100' })).toMatchObject({ iso: '100', aperture: '8' });
  });
  it('새 사진을 고르면 이전 사진의 EXIF 텍스트를 뺀다', () => {
    const overrides = { topLeft: '직접', exif: { lens: '옛 렌즈' } };
    expect(withoutExifText(overrides)).toEqual({ topLeft: '직접' });
    const plain = { topLeft: '직접' };
    expect(withoutExifText(plain)).toBe(plain);
  });
  it('비교 키는 EXIF가 있는 장의 고친 칸만 — 필름 스캔본이면 빈 문자열', () => {
    const touched = new Set<TouchedField>(['iso', 'camera', 'aperture']);
    expect(touchedExifKey(touched, [undefined, undefined])).toBe('');
    expect(touchedExifKey(touched, [{ iso: '100' }, undefined])).toBe('iso,camera');
    expect(touchedExifKey(touched, [exifA])).toBe('iso,aperture,camera');
  });
  it('새 묶음에 EXIF 사진이 있으면 EXIF 칸의 고침 표시를 지우고 카메라 선택은 남긴다', () => {
    const touched = new Set<TouchedField>(['iso', 'date', 'camera']);
    expect([...touchedForNewBatch(touched, [exifA, undefined])]).toEqual(['camera']);
    // 필름 스캔본 묶음은 그대로 이어 쓴다
    expect(touchedForNewBatch(touched, [undefined])).toBe(touched);
  });
  const presets: Camera[] = [
    { id: 'xe5', brand: 'Fujifilm', model: 'X-E5', lens: '' },
    { id: 'samurai', brand: 'Kyocera', model: 'Samurai', lens: '25-75mm' },
  ];
  const fuji: PhotoExif = { ...exifA, make: 'Fujifilm', model: 'X-E5' };
  const sony: PhotoExif = { ...exifB, make: 'Sony', model: 'ILCE-7M4', lens: 'FE 35mm F1.8' };
  it('여러 장: 카메라를 손으로 고르지 않았으면 장마다 자기 EXIF 카메라', () => {
    const [a, b] = [photoInputs(common, none, fuji, presets), photoInputs(common, none, sony, presets)];
    expect(a.cameraId).toBe('xe5');
    expect(b.cameraId).toBe('none');
    expect(b.overrides.exif?.camera).toBe('Sony ILCE-7M4');
    const slotsB = deriveSlots(b, b.overrides);
    expect(slotsB.topRight).toBe('Sony ILCE-7M4');
    expect(slotsB.logo).toEqual({ kind: 'none' });
  });
  it('카메라를 손으로 고르면 모든 장에 그 카메라, 프리셋 렌즈가 EXIF 렌즈보다 우선', () => {
    const touched = new Set<TouchedField>(['camera']);
    const chosen = photoInputs({ ...common, cameraId: 'samurai' }, touched, sony, presets);
    expect(chosen.cameraId).toBe('samurai');
    expect(chosen.overrides.exif).toBeUndefined();
    expect(deriveSlots({ ...chosen, camera: presets[1] }, chosen.overrides).bottomRight).toBe('25-75mm');
    // 고른 프리셋에 렌즈가 없으면 EXIF 렌즈
    const noLens = photoInputs({ ...common, cameraId: 'xe5' }, touched, sony, presets);
    expect(noLens.overrides.exif).toEqual({ lens: 'FE 35mm F1.8' });
  });
  it('EXIF 사진은 앞 사진(앨범)의 EXIF 텍스트를 물려받지 않는다', () => {
    const result = photoInputs({ ...common, overrides: { exif: { camera: '옛 카메라', lens: '옛 렌즈' } } }, none, exifB, presets);
    expect(result.overrides.exif).toBeUndefined();
  });
});

describe('띠의 렌즈·필름 자리', () => {
  const camera: Camera = { id: 'c', brand: 'Fujifilm', model: 'X-T5', lens: '프리셋 렌즈' };
  const film = { id: 'f', brand: 'Kodak', name: 'Portra 400', iso: 400 };
  const base = { date: '', iso: '', aperture: '', shutter: '', photographer: '' };
  it('EXIF 렌즈가 프리셋 렌즈보다, 필름 시뮬레이션은 필름 프리셋이 없을 때만', () => {
    expect(deriveSlots({ ...base, camera }, { exif: { lens: 'XF23mmF2', film: 'Classic Chrome' } }).bottomRight).toBe('XF23mmF2 / Classic Chrome');
    expect(deriveSlots({ ...base, camera, film }, { exif: { lens: 'XF23mmF2', film: 'Classic Chrome' } }).bottomRight).toBe('XF23mmF2 / Kodak Portra 400');
    expect(deriveSlots({ ...base, camera }, {}).bottomRight).toBe('프리셋 렌즈');
  });
  it('카메라 프리셋이 없으면 EXIF 기종, 있으면 프리셋', () => {
    expect(deriveSlots(base, { exif: { camera: 'Fujifilm X-E5' } }).topRight).toBe('Fujifilm X-E5');
    expect(deriveSlots({ ...base, camera }, { exif: { camera: 'Fujifilm X-E5' } }).topRight).toBe('Fujifilm X-T5');
  });
  it('실제 X-E5 값으로 그린 띠', () => {
    const exif: PhotoExif = { date: '2026-12-19', iso: '400', aperture: '4', shutter: '1/100', make: 'Fujifilm', model: 'X-E5', lens: 'XF35mmF1.4 R', film: 'Classic Negative' };
    const values = photoInputs(common, none, exif);
    const slots = deriveSlots(values, values.overrides);
    expect(slots).toMatchObject({ topLeft: 'ISO400 F4 1/100s', topRight: 'Fujifilm X-E5', bottomRight: 'XF35mmF1.4 R / Classic Negative' });
    expect(slots.bottomLeft).toContain('2026.12.19');
  });
  it('직접 고친 줄은 EXIF 텍스트로 바뀌지 않는다', () => {
    expect(deriveSlots({ ...base, camera }, { bottomRight: '직접 쓴 줄', exif: { film: 'Classic Chrome' } }).bottomRight).toBe('직접 쓴 줄');
  });
  it('저장 정규화는 EXIF 텍스트를 남기고 빈 값·깨진 값은 뺀다', () => {
    expect(normalizeSlotOverrides({ exif: { lens: ' XF23mmF2 ', film: '' } }).exif).toEqual({ lens: 'XF23mmF2' });
    expect(normalizeSlotOverrides({ exif: { lens: 3 } as unknown as { lens: string } }).exif).toBeUndefined();
    expect('exif' in normalizeSlotOverrides({})).toBe(false);
  });
  it('EXIF 텍스트가 바뀌면 저장하지 않은 편집으로 본다', () => {
    const original = new Blob(['a']);
    const inputs = { ...common, overrides: { exif: { lens: 'A' } } };
    const slots = deriveSlots({ ...inputs }, inputs.overrides);
    const saved = editorSnapshot(original, inputs, slots);
    expect(hasUnsavedEdits(editorSnapshot(original, inputs, slots), saved)).toBe(false);
    expect(hasUnsavedEdits(editorSnapshot(original, { ...inputs, overrides: { exif: { lens: 'B' } } }, slots), saved)).toBe(true);
  });
});
