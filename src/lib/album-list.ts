// 앨범 목록보기의 순수 로직 — 표시 문자열, 선택 정리, 일괄 삭제 결과, 다운로드 파일명, 보기 기억.
import { renderedFilename, type AlbumItem } from '@/lib/album-gallery';
import { uniqueExportNames } from '@/lib/batch-export';
import type { Camera, Film } from '@/lib/models';
import { exposureSettingsText, parseExposureSpec } from '@/lib/slots';

export type AlbumViewMode = 'grid' | 'list';
const VIEW_STORAGE_KEY = 'filmstrip.album-view';
export const EMPTY_CELL = '—';

/** 지난 보기 선택. 저장소를 못 쓰거나 값이 이상하면 격자. */
export function readAlbumViewMode(): AlbumViewMode {
  try { return window.localStorage.getItem(VIEW_STORAGE_KEY) === 'list' ? 'list' : 'grid'; } catch { return 'grid'; }
}
export function writeAlbumViewMode(mode: AlbumViewMode): void {
  try { window.localStorage.setItem(VIEW_STORAGE_KEY, mode); } catch { /* 기억하지 못해도 전환은 된다. */ }
}

export function cameraName(id: string | null | undefined, cameras: readonly Camera[]): string {
  const camera = id ? cameras.find((item) => item.id === id) : undefined;
  return camera ? [camera.brand, camera.model].filter(Boolean).join(' ') || EMPTY_CELL : EMPTY_CELL;
}
export function filmName(id: string | null | undefined, films: readonly Film[]): string {
  const film = id ? films.find((item) => item.id === id) : undefined;
  return film ? `${film.brand} ${film.name}`.trim() || EMPTY_CELL : EMPTY_CELL;
}

/** 띠와 같은 규칙의 촬영 설정 문자열. 카메라 프리셋이 없으면 수동 노출로 본다. */
export function albumSettingsText(item: Pick<AlbumItem, 'camera_id' | 'iso' | 'aperture' | 'shutter' | 'slot_overrides'>, cameras: readonly Camera[]): string {
  const camera = item.camera_id ? cameras.find((entry) => entry.id === item.camera_id) : undefined;
  const text = exposureSettingsText({ iso: item.iso ?? '', aperture: item.aperture ?? '', shutter: item.shutter ?? '', camera }, parseExposureSpec(item.slot_overrides?.exposureSpec));
  return text || EMPTY_CELL;
}

/** `2026-11-25` → `2026.11.25`(띠 날짜 표기와 같게). */
export function takenOnText(value: string | null | undefined): string {
  return value ? value.replaceAll('-', '.') : EMPTY_CELL;
}
/** 저장 시각을 내 시간대의 날짜로. */
export function savedOnText(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return EMPTY_CELL;
  const pad = (number: number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}`;
}

/** 목록에 없는 id를 선택에서 뺀다. 바뀐 게 없으면 같은 Set을 돌려준다. */
export function pruneSelection(selected: ReadonlySet<string>, ids: Iterable<string>): Set<string> {
  const present = new Set(ids);
  const next = new Set([...selected].filter((id) => present.has(id)));
  return next.size === selected.size ? selected as Set<string> : next;
}

export interface BulkDeleteResult { deleted: string[]; failed: string[]; error: unknown }
export interface BulkDeleteHandlers {
  /** 한 장을 지운 직후(화면 반영용) */
  onDeleted?: (id: string) => void;
  /** 한 장을 시도할 때마다(성공·실패 모두) 지금까지 처리한 장 수 */
  onProgress?: (done: number) => void;
  /** false면 남은 장을 시도하지 않고 실패로 남긴다(화면을 떠난 경우 등) */
  isActive?: () => boolean;
}
/** 한 장씩 순서대로 지운다. 실패해도 다음 장을 계속한다. */
export async function deleteSequentially(ids: readonly string[], remove: (id: string) => Promise<void>, { onDeleted, onProgress, isActive = () => true }: BulkDeleteHandlers = {}): Promise<BulkDeleteResult> {
  const result: BulkDeleteResult = { deleted: [], failed: [], error: null };
  for (const [index, id] of ids.entries()) {
    if (!isActive()) { result.failed.push(...ids.slice(index)); break; }
    try { await remove(id); result.deleted.push(id); onDeleted?.(id); }
    catch (error) { result.failed.push(id); result.error ??= error; }
    onProgress?.(index + 1);
  }
  return result;
}
export function bulkDeleteFailureMessage(total: number, failed: number): string {
  return failed ? `${total}장 중 ${failed}장을 삭제하지 못했습니다.` : '';
}

/** 일괄 다운로드 파일명. 1장은 단건 내보내기와 같게, 여러 장은 ZIP 안에서 겹치지 않게. */
export function bulkDownloadNames(items: readonly Pick<AlbumItem, 'id' | 'original_filename'>[]): string[] {
  if (items.length === 1) return [renderedFilename(items[0])];
  return uniqueExportNames(items.map((item) => item.original_filename || `photo-${item.id}`));
}
