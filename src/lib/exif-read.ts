// 사진 파일에서 EXIF를 읽는다 — 브라우저 안에서만(사진을 밖으로 보내지 않음). exifr는 처음 쓸 때 불러온다(첫 화면 번들에 넣지 않음).
import { mapExif, type PhotoExif, type RawExif } from '@/lib/exif';

// 블록별로 필요한 태그만 읽는다(최상위 pick은 MakerNote와 함께 쓰면 exifr가 실패한다)
export const EXIF_READ_OPTIONS = {
  ifd0: { pick: ['Make', 'Model'] },
  exif: { pick: ['DateTimeOriginal', 'CreateDate', 'ISO', 'FNumber', 'ExposureTime', 'LensModel', 'MakerNote'] },
  // 날짜를 Date로 바꾸지 않고 원래 문자열로 받아 사진의 현지 날짜를 그대로 쓴다(시간대 변환으로 하루 밀리지 않게)
  makerNote: true, reviveValues: false, gps: false, interop: false, ifd1: false, xmp: false, icc: false, iptc: false, jfif: false, ihdr: false,
};

/** 한 장의 EXIF. 없거나 못 읽으면 undefined(필름 스캔본 흐름은 그대로) */
export async function readPhotoExif(file: Blob): Promise<PhotoExif | undefined> {
  try {
    const { parse } = await import('exifr/dist/lite.esm.mjs');
    // 후지 필름 시뮬레이션을 읽으려고 MakerNote 원본 바이트도 받는다(후지만 해석)
    const raw: unknown = await parse(file, EXIF_READ_OPTIONS);
    return raw && typeof raw === 'object' ? mapExif(raw as RawExif) : undefined;
  } catch { return undefined; }
}

/** 여러 장을 차례로 읽는다(순서 유지). */
export async function readPhotosExif(files: readonly Blob[]): Promise<(PhotoExif | undefined)[]> {
  const result: (PhotoExif | undefined)[] = [];
  for (const file of files) result.push(await readPhotoExif(file));
  return result;
}
