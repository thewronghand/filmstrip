import { downloadBlob } from '@/lib/download';
import type { AlbumInputs } from '@/lib/album';
import { placeholderColumnAvailable } from '@/lib/album-placeholder';
import { disablePublicColumn, isMissingPublicColumn, publicColumnAvailable, retryWithoutMissingColumns } from '@/lib/album-visibility';
import { parseCaptionLayout } from '@/lib/caption-presets';
import { deleteObjectBatches } from '@/lib/storage-objects';
import { requestDownloadUrls } from '@/lib/storage';
import { exposureSpecKey, type FrameSlots, type SlotOverrides } from '@/lib/slots';
import { isDefaultTransform, parsePhotoTransform, transformKey, type PhotoTransform } from '@/lib/transform';
import { createClient } from '@/lib/supabase/browser';

export const ALBUM_PAGE_SIZE = 30;
export interface AlbumItem {
  id: string;
  updated_at: string;
  original_key: string;
  rendered_key: string;
  thumbnail_key: string;
  thumbnail_width: number;
  thumbnail_height: number;
  original_filename: string | null;
  placeholder: string | null;
  /** 게스트 공개 여부(칸이 없는 DB에서는 true) */
  is_public: boolean;
  taken_on?: string | null;
  /** 목록보기 표시용(0001부터 있는 칸) */
  camera_id?: string | null;
  film_id?: string | null;
  iso?: string;
  aperture?: string;
  shutter?: string;
  slot_overrides?: SlotOverrides | null;
}

const BASE_ALBUM_COLUMNS = 'id,updated_at,taken_on,original_key,rendered_key,thumbnail_key,thumbnail_width,thumbnail_height,original_filename,camera_id,film_id,iso,aperture,shutter,slot_overrides';
// 0003·0004 미적용 DB에서는 없는 칸을 빼고 읽는다
function albumColumns(): string {
  return `${BASE_ALBUM_COLUMNS}${publicColumnAvailable() ? ',is_public' : ''}${placeholderColumnAvailable() ? ',placeholder' : ''}`;
}
function normalizeAlbumItem(item: AlbumItem): AlbumItem {
  return { ...item, placeholder: item.placeholder ?? null, is_public: item.is_public ?? true };
}
export async function readAlbumPage(offset: number): Promise<AlbumItem[]> {
  const client = createClient();
  const { data, error } = await retryWithoutMissingColumns(() => client.from('photos').select(albumColumns())
    .order('updated_at', { ascending: false }).order('id', { ascending: false }).range(offset, offset + ALBUM_PAGE_SIZE - 1));
  if (error) throw error;
  return (data as unknown as AlbumItem[]).map(normalizeAlbumItem);
}

export async function readAlbumItem(id: string): Promise<AlbumItem> {
  const client = createClient();
  const { data, error } = await retryWithoutMissingColumns(() => client.from('photos').select(albumColumns()).eq('id', id).maybeSingle());
  if (error) throw error;
  if (!data) throw new Error('앨범 사진을 찾을 수 없습니다.');
  return normalizeAlbumItem(data as unknown as AlbumItem);
}

/** 공개 여부만 바꾼다(updated_at·앨범 순서는 DB 트리거가 유지). */
export async function updateAlbumPhotoPublic(id: string, isPublic: boolean): Promise<void> {
  if (!publicColumnAvailable()) throw new Error('공개 설정을 아직 쓸 수 없습니다.');
  const { data, error } = await createClient().from('photos').update({ is_public: isPublic }).eq('id', id).select('id').maybeSingle();
  if (isMissingPublicColumn(error)) { disablePublicColumn(); throw new Error('공개 설정을 아직 쓸 수 없습니다.'); }
  if (error) throw error;
  if (!data) throw new Error('앨범 사진을 찾을 수 없습니다.');
}

export interface AlbumChange { id: string; kind: 'insert' | 'update'; sequence: number }
export interface AlbumPage { id: number; items: AlbumItem[] }
export interface AlbumPages { pages: AlbumPage[]; nextPageId: number; offset: number; hasMore: boolean; loading: boolean }
export type AlbumPagesAction =
  | { type: 'loaded'; items: AlbumItem[] }
  | { type: 'more'; items: AlbumItem[] }
  | { type: 'saved'; item: AlbumItem; kind: 'insert' | 'update' }
  | { type: 'deleted'; id: string }
  | { type: 'load-failed' };
export const initialAlbumPages: AlbumPages = { pages: [], nextPageId: 0, offset: 0, hasMore: false, loading: true };

export function reduceAlbumPages(state: AlbumPages, action: AlbumPagesAction): AlbumPages {
  if (action.type === 'load-failed') return { ...state, loading: false };
  if (action.type === 'loaded') return { pages: action.items.length ? [{ id: state.nextPageId, items: action.items }] : [], nextPageId: state.nextPageId + (action.items.length ? 1 : 0), offset: action.items.length, hasMore: action.items.length === ALBUM_PAGE_SIZE, loading: false };
  if (action.type === 'more') {
    const seen = new Set(state.pages.flatMap((page) => page.items.map((item) => item.id)));
    const added = action.items.filter((item) => { if (seen.has(item.id)) return false; seen.add(item.id); return true; });
    return { ...state, pages: added.length ? [...state.pages, { id: state.nextPageId, items: added }] : state.pages, nextPageId: state.nextPageId + (added.length ? 1 : 0), offset: state.offset + action.items.length, hasMore: action.items.length === ALBUM_PAGE_SIZE };
  }
  if (action.type === 'deleted') {
    const exists = state.pages.some((page) => page.items.some((item) => item.id === action.id));
    return { ...state, pages: state.pages.map((page) => page.items.some((item) => item.id === action.id) ? { ...page, items: page.items.filter((item) => item.id !== action.id) } : page).filter((page) => page.items.length), offset: Math.max(0, state.offset - (exists ? 1 : 0)) };
  }
  const exists = state.pages.some((page) => page.items.some((item) => item.id === action.item.id));
  if (action.kind === 'update') {
    return { ...state, pages: state.pages.map((page) => page.items.some((item) => item.id === action.item.id) ? { ...page, items: page.items.map((item) => item.id === action.item.id ? action.item : item) } : page) };
  }
  const pages = state.pages.map((page) => page.items.some((item) => item.id === action.item.id) ? { ...page, items: page.items.filter((item) => item.id !== action.item.id) } : page);
  const createPage = !pages.length;
  if (createPage) pages.push({ id: state.nextPageId, items: [] });
  pages[0] = { ...pages[0], items: [action.item, ...pages[0].items] };
  return { ...state, pages: pages.filter((page) => page.items.length), nextPageId: state.nextPageId + (createPage ? 1 : 0), offset: state.offset + (exists ? 0 : 1) };
}

export function albumPhotoLabel(item: AlbumItem): string {
  return item.original_filename?.trim() || item.taken_on || item.updated_at.slice(0, 10) || item.id;
}

export function thumbnailKeysToRequest(keys: string[], cached: Record<string, string>, pending: Set<string>, renew: boolean): string[] {
  return [...new Set(keys)].filter((key) => !pending.has(key) && (renew || !cached[key]));
}

/** 공통 입력에 한 장의 변환을 채운다(기본값이면 transform 키 없음). */
export function withPhotoTransform(inputs: AlbumInputs, transform: PhotoTransform | undefined): AlbumInputs {
  const overrides = { ...inputs.overrides };
  delete overrides.transform;
  if (transform && !isDefaultTransform(transform)) overrides.transform = transform;
  return { ...inputs, overrides };
}

/** transforms: 묶음 스냅숏의 장별 변환 키(originals와 같은 순서). 단일 스냅숏은 inputs 안의 overrides.transform으로 비교한다. */
export interface EditorSnapshot { original: Blob | null; inputs: string; originals?: readonly Blob[]; transforms?: readonly string[] }
export function editorSnapshot(original: Blob | null, inputs: AlbumInputs, slots: FrameSlots): EditorSnapshot {
  const { date, cameraId, filmId, iso, aperture, shutter, photographer, overrides } = inputs;
  const logo = overrides.logo;
  const renderedLogo = slots.logo;
  return { original, inputs: JSON.stringify([date, cameraId, filmId, iso, aperture, shutter, photographer, parseCaptionLayout(overrides.layout), overrides.topLeft, overrides.bottomLeft, overrides.topRight, overrides.bottomRight, logo?.kind, logo?.kind === 'source' ? logo.source : logo?.kind === 'text' ? logo.text : null, slots.topLeft, slots.bottomLeft, slots.topRight, slots.bottomRight, renderedLogo, transformKey(overrides.transform), exposureSpecKey(overrides.exposureSpec)]) };
}
export function editorBatchSnapshot(originals: readonly Blob[], inputs: AlbumInputs, slots: FrameSlots, transforms: readonly (PhotoTransform | undefined)[] = []): EditorSnapshot {
  return { ...editorSnapshot(originals[0] ?? null, inputs, slots), originals: [...originals], transforms: originals.map((_, index) => transformKey(transforms[index])) };
}
export function hasUnsavedEdits(current: EditorSnapshot | null, saved: EditorSnapshot | null): boolean {
  if (!current) return false;
  if (!saved || current.original !== saved.original || current.inputs !== saved.inputs) return true;
  const currentOriginals = current.originals ?? (current.original ? [current.original] : []);
  const savedOriginals = saved.originals ?? (saved.original ? [saved.original] : []);
  if (currentOriginals.length !== savedOriginals.length || currentOriginals.some((original, index) => original !== savedOriginals[index])) return true;
  // 장별 변환 — 없는 쪽은 기본값으로 본다
  const defaultKey = transformKey(undefined);
  return currentOriginals.some((_, index) => (current.transforms?.[index] ?? defaultKey) !== (saved.transforms?.[index] ?? defaultKey));
}

/**
 * 앨범에서 연 사진의 편집기 상태. 저장된 변환은 그 장에 두고 공통 입력(overrides)에서는 뺀다.
 * albumSavedSnapshot은 장 단위(변환 포함), savedSnapshot은 편집기 묶음 단위(장별 변환 키 포함)다.
 */
export function openedAlbumState(original: Blob, inputs: AlbumInputs, slots: FrameSlots): { transform: PhotoTransform; commonInputs: AlbumInputs; albumSavedSnapshot: EditorSnapshot; savedSnapshot: EditorSnapshot } {
  const transform = parsePhotoTransform(inputs.overrides.transform);
  const commonInputs = withPhotoTransform(inputs, undefined);
  return {
    transform, commonInputs,
    albumSavedSnapshot: editorSnapshot(original, withPhotoTransform(inputs, transform), slots),
    savedSnapshot: editorBatchSnapshot([original], commonInputs, slots, [transform]),
  };
}

export interface AlbumTrackedPhoto {
  id: string;
  original: Blob;
  albumId: string | null;
  albumSavedSnapshot?: EditorSnapshot;
  /** 이 장의 방향 변환(없으면 기본값) */
  transform?: PhotoTransform;
}

export function markAlbumPhotoSaved<T extends AlbumTrackedPhoto>(photos: readonly T[], photoId: string, albumId: string, snapshot: EditorSnapshot): T[] {
  return photos.map((photo) => photo.id === photoId ? { ...photo, albumId, albumSavedSnapshot: snapshot } : photo);
}

export function isAlbumPhotoCurrent(photo: AlbumTrackedPhoto, inputs: AlbumInputs, slots: FrameSlots): boolean {
  return Boolean(photo.albumId && photo.albumSavedSnapshot && !hasUnsavedEdits(editorSnapshot(photo.original, withPhotoTransform(inputs, photo.transform), slots), photo.albumSavedSnapshot));
}

export function savedBatchSnapshot(photos: readonly AlbumTrackedPhoto[], inputs: AlbumInputs, slots: FrameSlots): EditorSnapshot | null {
  if (!photos.length || !photos.every((photo) => isAlbumPhotoCurrent(photo, inputs, slots))) return null;
  return editorBatchSnapshot(photos.map((photo) => photo.original), inputs, slots, photos.map((photo) => photo.transform));
}

export async function deleteAlbumPhoto(id: string): Promise<void> {
  const client = createClient();
  const { data, error } = await client.from('photos').select('id,original_key,rendered_key,thumbnail_key').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('앨범 사진을 찾을 수 없습니다.');
  const item = data as Pick<AlbumItem, 'id' | 'original_key' | 'rendered_key' | 'thumbnail_key'>;
  // 객체 삭제가 끝날 때까지 재시도에 필요한 행과 키를 보존한다.
  await deleteObjectBatches([item.original_key, item.rendered_key, item.thumbnail_key]);
  const result = await client.from('photos').delete().eq('id', id).eq('original_key', item.original_key).eq('rendered_key', item.rendered_key).eq('thumbnail_key', item.thumbnail_key).select('id').maybeSingle();
  if (result.error) throw result.error;
  if (!result.data) throw new Error('사진이 변경되어 삭제를 완료하지 못했습니다.');
}

export function renderedFilename(item: Pick<AlbumItem, 'id' | 'original_filename'>): string {
  const source = (item.original_filename || `photo-${item.id}`).replace(/[\u0000-\u001f\u007f/\\]/g, '_').trim();
  const basename = source.replace(/\.[^.]+$/, '').trim() || `photo-${item.id}`;
  return `${Array.from(basename).slice(0, 90).join('')}-filmstrip.jpg`;
}

export function isMobileShareDevice(userAgent: string, platform: string, maxTouchPoints: number): boolean {
  return /Android|iPhone|iPad|iPod/i.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1);
}

export interface PreparedShare { kind: 'share'; photoId: string; file: File; filename: string }
export type AlbumExportPreparation = PreparedShare | { kind: 'downloaded' };

export async function prepareAlbumExport(item: AlbumItem, signal?: AbortSignal): Promise<AlbumExportPreparation> {
  const filename = renderedFilename(item);
  const { urls } = await requestDownloadUrls([item.rendered_key], filename);
  if (signal?.aborted) throw new DOMException('취소되었습니다.', 'AbortError');
  const url = urls.find((entry) => entry.key === item.rendered_key)?.url;
  if (!url) throw new Error('이미지 주소를 불러오지 못했습니다.');
  const response = await fetch(url, { cache: 'no-store', signal });
  if (!response.ok) throw new Error('이미지를 불러오지 못했습니다.');
  const blob = await response.blob();
  if (signal?.aborted) throw new DOMException('취소되었습니다.', 'AbortError');
  const file = new File([blob], filename, { type: 'image/jpeg' });
  let canShare = false;
  if (isMobileShareDevice(navigator.userAgent, navigator.platform, navigator.maxTouchPoints) && typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
    try { canShare = navigator.canShare({ files: [file] }); } catch { /* 파일 공유를 지원하지 않으면 다운로드한다. */ }
  }
  if (canShare) return { kind: 'share', photoId: item.id, file, filename };
  downloadBlob(blob, filename);
  return { kind: 'downloaded' };
}

export function sharePreparedPhoto(prepared: PreparedShare): Promise<'shared' | 'downloaded' | 'cancelled'> {
  function fallback(error: unknown): 'downloaded' | 'cancelled' {
    if (error && typeof error === 'object' && 'name' in error && error.name === 'AbortError') return 'cancelled';
    downloadBlob(prepared.file, prepared.filename);
    return 'downloaded';
  }
  try {
    // 클릭 처리 중 동기적으로 호출해 브라우저의 사용자 제스처를 유지한다.
    return navigator.share({ files: [prepared.file] }).then(() => 'shared' as const, fallback);
  } catch (error) { return Promise.resolve(fallback(error)); }
}
