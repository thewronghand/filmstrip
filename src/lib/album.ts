import { loadImage } from '@/lib/download';
import { parseExifText } from '@/lib/exif';
import { editorSnapshot } from '@/lib/album-gallery';
import { glowColumnAvailable } from '@/lib/album-glow';
import { createAlbumPlaceholder, placeholderColumnAvailable } from '@/lib/album-placeholder';
import type { Glow } from '@/lib/glow';
import { glowFromImage } from '@/lib/glow-image';
import { publicColumnAvailable, retryWithoutMissingColumns } from '@/lib/album-visibility';
import { loadFrameFonts } from '@/lib/font';
import { drawFrame, type LogoImages } from '@/lib/frame';
import { calculateLayout } from '@/lib/layout';
import { resolveStripDesign } from '@/lib/strip-design';
import { isDefaultExposureSpec, parseExposureSpec, type FrameSlots, type SlotOverrides } from '@/lib/slots';
import { deleteObjectBatches, downloadObjects, uploadObject } from '@/lib/storage-objects';
import { createClient } from '@/lib/supabase/browser';
import { DEFAULT_TRANSFORM, isDefaultTransform, parsePhotoTransform, transformedSize, type PhotoTransform } from '@/lib/transform';

export interface AlbumInputs {
  date: string;
  cameraId: string;
  filmId: string;
  iso: string;
  aperture: string;
  shutter: string;
  photographer: string;
  overrides: SlotOverrides;
}

interface PhotoRow {
  id: string;
  taken_on: string | null;
  camera_id: string | null;
  film_id: string | null;
  iso: string;
  aperture: string;
  shutter: string;
  photographer: string;
  slot_overrides: SlotOverrides;
  original_key: string;
  original_width: number;
  original_height: number;
  original_mime: string;
  original_bytes: number;
  original_filename: string | null;
  rendered_key: string;
  rendered_width: number;
  rendered_height: number;
  rendered_format: string;
  thumbnail_key: string;
  thumbnail_width: number;
  thumbnail_height: number;
  is_public?: boolean;
}

export interface RenderedAlbumImages {
  rendered: Blob;
  renderedWidth: number;
  renderedHeight: number;
  thumbnail: Blob;
  thumbnailWidth: number;
  thumbnailHeight: number;
  placeholder: string | null;
  /** 로딩 효과 색 번짐(계산 실패 시 null — 선택값) */
  glow?: Glow | null;
}

/**
 * slot_overrides를 정규화한다(옛 데이터·저장 payload 공통).
 * 디자인은 스냅숏(design)으로 — 없거나 깨졌으면 구버전 layout의 내장 디자인, 그것도 없으면 기본. layout 키는 남기지 않는다.
 * transform·exposureSpec은 파싱해 기본값이면 키를, exif(기종·렌즈·필름 시뮬레이션)는 값이 없으면 키를 뺀다.
 */
export function normalizeSlotOverrides(overrides: SlotOverrides | null | undefined): SlotOverrides {
  const { transform, exposureSpec, design, layout, exif, ...rest } = overrides ?? {};
  const parsed = parsePhotoTransform(transform);
  const exifText = parseExifText(exif);
  const spec = parseExposureSpec(exposureSpec);
  const resolved = resolveStripDesign({ design, layout });
  return {
    ...rest, design: resolved, designId: resolved.id,
    ...(isDefaultTransform(parsed) ? {} : { transform: parsed }),
    ...(isDefaultExposureSpec(spec) ? {} : { exposureSpec: spec }),
    ...(exifText ? { exif: exifText } : {}),
  };
}

export function thumbnailDimensions(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, 1200 / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** 앨범 완성본 JPEG 품질(인스타용 여백 내보내기도 같은 값을 쓴다) */
export const ALBUM_JPEG_QUALITY = 0.92;

export function canvasJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('이미지를 만들지 못했습니다.')), 'image/jpeg', quality));
}

export async function renderAlbumImages(image: HTMLImageElement, slots: FrameSlots, logos: LogoImages, transform: PhotoTransform = DEFAULT_TRANSFORM): Promise<RenderedAlbumImages> {
  await loadFrameFonts(slots);
  const size = transformedSize(image.naturalWidth, image.naturalHeight, transform);
  const layout = calculateLayout(size.width, size.height);
  const canvas = document.createElement('canvas');
  const thumbnailCanvas = document.createElement('canvas');
  try {
    canvas.width = layout.width; canvas.height = layout.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('이미지를 만들지 못했습니다.');
    drawFrame(context, image, slots, logos, 1, true, transform);
    const rendered = await canvasJpeg(canvas, ALBUM_JPEG_QUALITY);
    const thumbnail = thumbnailDimensions(layout.width, layout.height);
    thumbnailCanvas.width = thumbnail.width; thumbnailCanvas.height = thumbnail.height;
    const thumbnailContext = thumbnailCanvas.getContext('2d');
    if (!thumbnailContext) throw new Error('썸네일을 만들지 못했습니다.');
    thumbnailContext.imageSmoothingQuality = 'high';
    thumbnailContext.drawImage(canvas, 0, 0, thumbnail.width, thumbnail.height);
    const thumbnailBlob = await canvasJpeg(thumbnailCanvas, 0.85);
    // 색 번짐은 썸네일(시안이 분석한 것과 같은 크기)에서 — 아래 흐린 미리보기가 thumbnailCanvas를 덮어쓰기 전에
    const glow = glowFromImage(thumbnailCanvas, thumbnail.width, thumbnail.height);
    const placeholder = createAlbumPlaceholder(canvas, layout.width, layout.height, thumbnailCanvas);
    return {
      rendered, renderedWidth: layout.width, renderedHeight: layout.height,
      thumbnail: thumbnailBlob, thumbnailWidth: thumbnail.width, thumbnailHeight: thumbnail.height, placeholder, glow,
    };
  } finally {
    canvas.width = 1; canvas.height = 1;
    thumbnailCanvas.width = 1; thumbnailCanvas.height = 1;
  }
}

export async function prepareAlbumPhoto<T extends { original: Blob }>(photo: T, inputs: AlbumInputs, slots: FrameSlots, logos: LogoImages) {
  const image = await loadImage(photo.original);
  try {
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('사진을 읽을 수 없습니다.');
    const width = image.naturalWidth; const height = image.naturalHeight;
    // 원본 크기는 그대로 기록하고, 완성본·썸네일은 이 장의 변환(inputs.overrides.transform)으로 그린다
    const images = await renderAlbumImages(image, slots, logos, parsePhotoTransform(inputs.overrides.transform));
    return { photo, width, height, images, inputs, snapshot: editorSnapshot(photo.original, inputs, slots) };
  } finally { image.removeAttribute('src'); }
}

type Client = ReturnType<typeof createClient>;
async function readPhoto(client: Client, id: string): Promise<PhotoRow | null> {
  const { data, error } = await client.from('photos').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data as PhotoRow | null;
}

export async function loadAlbumPhoto(id: string): Promise<{ id: string; image: HTMLImageElement; original: Blob; name: string; isPublic: boolean; inputs: AlbumInputs }> {
  const client = createClient();
  const photo = await readPhoto(client, id);
  if (!photo) throw new Error('앨범 사진을 찾을 수 없습니다.');
  const [cameras, films, blobs] = await Promise.all([
    client.from('cameras').select('id'),
    client.from('films').select('id'),
    downloadObjects([photo.original_key]),
  ]);
  if (cameras.error) throw cameras.error;
  if (films.error) throw films.error;
  const fetched = blobs.get(photo.original_key);
  if (!fetched) throw new Error('원본을 불러오지 못했습니다.');
  const original = fetched.type === photo.original_mime ? fetched : fetched.slice(0, fetched.size, photo.original_mime);
  const image = await loadImage(original);
  const extension = photo.original_mime === 'image/png' ? 'png' : photo.original_mime === 'image/webp' ? 'webp' : 'jpg';
  return {
    id: photo.id, image, original, name: photo.original_filename || `photo-${photo.id}.${extension}`, isPublic: photo.is_public ?? true,
    inputs: {
      date: photo.taken_on ?? '',
      cameraId: photo.camera_id && cameras.data.some((camera: { id: string }) => camera.id === photo.camera_id) ? photo.camera_id : 'none',
      filmId: photo.film_id && films.data.some((film: { id: string }) => film.id === photo.film_id) ? photo.film_id : 'none',
      iso: photo.iso, aperture: photo.aperture, shutter: photo.shutter, photographer: photo.photographer,
      overrides: normalizeSlotOverrides(photo.slot_overrides),
    },
  };
}

interface SaveAlbumPhoto {
  id: string | null;
  newId?: string;
  original: Blob;
  originalFilename?: string;
  originalWidth: number;
  originalHeight: number;
  images: RenderedAlbumImages;
  inputs: AlbumInputs;
  /** 게스트 공개 여부. 없으면 DB 값(새 사진은 기본 공개)을 그대로 둔다. */
  isPublic?: boolean;
}

export interface AlbumSaveProgress { stage: 'original' | 'rendered' | 'thumbnail' | 'database'; percent?: number }

async function cleanupAfterFailure(client: Client, id: string, pendingKeys: string[], writeAttempted: boolean, writeRejected: boolean): Promise<PhotoRow | null> {
  if (!pendingKeys.length) return null;
  try {
    const current = writeAttempted ? await readPhoto(client, id) : null;
    if (!writeAttempted || writeRejected) {
      const retained = new Set(current ? [current.original_key, current.rendered_key, current.thumbnail_key] : []);
      await deleteObjectBatches(pendingKeys.filter((key) => !retained.has(key)));
    }
    return current;
  } catch { return null; }
}

export async function saveAlbumPhoto(input: SaveAlbumPhoto, onProgress?: (progress: AlbumSaveProgress) => void): Promise<{ id: string; cleanupFailed: boolean }> {
  const client = createClient();
  const id = input.id ?? input.newId ?? crypto.randomUUID();
  const previous = input.id || input.newId ? await readPhoto(client, id) : null;
  if (input.id && !previous) throw new Error('앨범 사진을 찾을 수 없습니다.');
  const pendingKeys: string[] = [];
  let writeAttempted = false;
  let writeRejected = false;
  let renderedKey = '';
  let thumbnailKey = '';
  try {
    let originalKey = previous?.original_key;
    if (!originalKey) {
      onProgress?.({ stage: 'original', percent: 0 });
      originalKey = await uploadObject('original', input.original, pendingKeys, (percent) => onProgress?.({ stage: 'original', percent }));
    }
    onProgress?.({ stage: 'rendered', percent: 0 });
    renderedKey = await uploadObject('rendered', input.images.rendered, pendingKeys, (percent) => onProgress?.({ stage: 'rendered', percent }));
    onProgress?.({ stage: 'thumbnail', percent: 0 });
    thumbnailKey = await uploadObject('thumbnail', input.images.thumbnail, pendingKeys, (percent) => onProgress?.({ stage: 'thumbnail', percent }));
    const changes = {
      taken_on: input.inputs.date || null,
      camera_id: input.inputs.cameraId === 'none' ? null : input.inputs.cameraId,
      film_id: input.inputs.filmId === 'none' ? null : input.inputs.filmId,
      iso: input.inputs.iso, aperture: input.inputs.aperture, shutter: input.inputs.shutter,
      photographer: input.inputs.photographer, slot_overrides: normalizeSlotOverrides(input.inputs.overrides),
      rendered_key: renderedKey, rendered_width: input.images.renderedWidth, rendered_height: input.images.renderedHeight, rendered_format: 'jpeg',
      thumbnail_key: thumbnailKey, thumbnail_width: input.images.thumbnailWidth, thumbnail_height: input.images.thumbnailHeight,
    };
    onProgress?.({ stage: 'database' });
    writeAttempted = true;
    // 없는 칸(0003·0004·0007 미적용)은 그 칸을 빼고 다시 쓴다 — 이미지는 다시 올리지 않는다
    const write = () => {
      const payload = {
        ...changes,
        ...(placeholderColumnAvailable() ? { placeholder: input.images.placeholder } : {}),
        ...(glowColumnAvailable() ? { glow: input.images.glow ?? null } : {}),
        ...(publicColumnAvailable() && input.isPublic !== undefined ? { is_public: input.isPublic } : {}),
      };
      return previous
        ? client.from('photos').update(payload).eq('id', id).select('id').single()
        : client.from('photos').insert({ ...payload, id, original_key: originalKey, original_width: input.originalWidth, original_height: input.originalHeight, original_mime: input.original.type, original_bytes: input.original.size, original_filename: input.originalFilename ?? null }).select('id').single();
    };
    const result = await retryWithoutMissingColumns(write);
    if (result.error) {
      // Transport failures and gateway timeouts can precede a late DB commit.
      writeRejected = result.status >= 400 && result.status < 500 && result.status !== 408 && result.status !== 429;
      throw result.error;
    }
  } catch (error) {
    const current = await cleanupAfterFailure(client, id, pendingKeys, writeAttempted, writeRejected);
    // A timed-out response can hide a successful write; retain its objects and treat it as saved.
    if (!current || current.rendered_key !== renderedKey || current.thumbnail_key !== thumbnailKey || !renderedKey || !thumbnailKey) throw error;
  }
  if (!previous) return { id, cleanupFailed: false };
  const oldKeys = [previous.rendered_key, previous.thumbnail_key].filter((key) => key !== previous.original_key && !pendingKeys.includes(key));
  try { await deleteObjectBatches(oldKeys); return { id, cleanupFailed: false }; }
  catch { return { id, cleanupFailed: true }; }
}
