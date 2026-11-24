import type { Camera, Film, StoredLogo } from '@/lib/models';

/** 노출 칸(auto_exposure·aperture_spec·shutter_spec)은 0005 미적용 DB에 없어 선택 칸이다. */
export interface CameraRow { id: string; brand: string; model: string; lens: string; logo_id: string | null; auto_exposure?: boolean; aperture_spec?: string; shutter_spec?: string }
export interface FilmRow { id: string; brand: string; name: string; iso: number; logo_id: string | null }
export interface LogoRow { id: string; storage_key: string; mime: string; bytes: number; width: number | null; height: number | null; source_url: string; title: string }

// 기본값(꺼짐·빈 값)인 노출 칸은 logoId처럼 키를 뺀다
export function cameraFromRow(row: CameraRow): Camera {
  return {
    id: row.id, brand: row.brand, model: row.model, lens: row.lens, ...(row.logo_id ? { logoId: row.logo_id } : {}),
    ...(row.auto_exposure === true ? { autoExposure: true } : {}),
    ...(typeof row.aperture_spec === 'string' && row.aperture_spec ? { apertureSpec: row.aperture_spec } : {}),
    ...(typeof row.shutter_spec === 'string' && row.shutter_spec ? { shutterSpec: row.shutter_spec } : {}),
  };
}
/** includeExposure=false면 노출 칸 없이 쓴다(0005 미적용 DB). */
export function cameraToRow(camera: Camera, includeExposure = true): CameraRow {
  const row: CameraRow = { id: camera.id, brand: camera.brand, model: camera.model, lens: camera.lens, logo_id: camera.logoId ?? null };
  return includeExposure ? { ...row, auto_exposure: camera.autoExposure === true, aperture_spec: camera.apertureSpec ?? '', shutter_spec: camera.shutterSpec ?? '' } : row;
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
