import type { Camera, Film, StoredLogo } from '@/lib/models';

export interface CameraRow { id: string; brand: string; model: string; lens: string; logo_id: string | null }
export interface FilmRow { id: string; brand: string; name: string; iso: number; logo_id: string | null }
export interface LogoRow { id: string; storage_key: string; mime: string; bytes: number; width: number | null; height: number | null; source_url: string; title: string }

export function cameraFromRow(row: CameraRow): Camera {
  return { id: row.id, brand: row.brand, model: row.model, lens: row.lens, ...(row.logo_id ? { logoId: row.logo_id } : {}) };
}
export function cameraToRow(camera: Camera): CameraRow {
  return { id: camera.id, brand: camera.brand, model: camera.model, lens: camera.lens, logo_id: camera.logoId ?? null };
}
export function filmFromRow(row: FilmRow): Film {
  return { id: row.id, brand: row.brand, name: row.name, iso: row.iso, ...(row.logo_id ? { logoId: row.logo_id } : {}) };
}
export function filmToRow(film: Film): FilmRow {
  return { id: film.id, brand: film.brand, name: film.name, iso: film.iso, logo_id: film.logoId ?? null };
}
export function logoToRow(logo: StoredLogo, storageKey: string, width: number, height: number): LogoRow {
  return { id: logo.id, storage_key: storageKey, mime: logo.blob.type, bytes: logo.blob.size, width, height, source_url: logo.sourceUrl, title: logo.title };
}
export function logoFromRow(row: LogoRow, blob: Blob): StoredLogo {
  return { id: row.id, blob, sourceUrl: row.source_url, title: row.title };
}
