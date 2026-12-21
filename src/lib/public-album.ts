// 게스트 공개 앨범의 서버·브라우저 공용 타입과 입력 검증(순수 함수)
import type { Glow } from '@/lib/glow';
import { isProfileSlug } from '@/lib/profile';

export const PUBLIC_ALBUM_PAGE_SIZE = 30;
export const MAX_PUBLIC_IDS = 100;
export type PublicImageKind = 'thumbnail' | 'rendered';

export interface PublicAlbumItem {
  id: string;
  updated_at: string;
  taken_on: string | null;
  thumbnail_width: number;
  thumbnail_height: number;
  rendered_width: number;
  rendered_height: number;
  placeholder: string | null;
  /** 로딩 효과 색 번짐(0007 전 DB·백필 전 사진은 없음) */
  glow?: Glow | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

/** 쿼리의 offset: 없으면 0, 음이 아닌 안전한 정수 문자열만 허용한다. */
export function parsePublicOffset(value: string | null): number | null {
  if (value === null || value === '') return 0;
  if (!/^\d{1,9}$/.test(value)) return null;
  return Number(value);
}

export function isPublicImageKind(value: unknown): value is PublicImageKind {
  return value === 'thumbnail' || value === 'rendered';
}

/** 1~100개의 서로 다른 uuid만 받는다(중복은 하나로 합친다). */
export function parsePublicIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_PUBLIC_IDS) return null;
  if (!value.every(isUuid)) return null;
  return [...new Set(value.map((id: string) => id.toLowerCase()))];
}

/** 어느 사람 앨범인지(slug), 1~100개 uuid, 썸네일·완성본 종류만 받는다. */
export function parsePublicImageRequest(input: unknown): { slug: string; ids: string[]; kind: PublicImageKind } | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const { slug, ids, kind } = input as Record<string, unknown>;
  const parsed = parsePublicIds(ids);
  if (!isProfileSlug(slug) || !parsed || !isPublicImageKind(kind)) return null;
  return { slug, ids: parsed, kind };
}

/** 업로드 경로 형식(`<user>/<kind>/<uuid>.<ext>`)이고 요청한 종류일 때만 서명한다 — 원본·로고 경로 방어. */
export function isPublicObjectKey(key: unknown, kind: PublicImageKind): key is string {
  if (typeof key !== 'string') return false;
  const parts = key.split('/');
  return parts.length === 3 && isUuid(parts[0]) && parts[1] === kind && /^[0-9a-f-]{36}\.(?:jpg|png|webp)$/i.test(parts[2]) && isUuid(parts[2].split('.')[0]);
}

/** DB 함수가 아직 없을 때(0004 미적용) — PostgREST/Postgres의 함수 없음 코드 */
export function isMissingFunction(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  return code === '42883' || code === 'PGRST202';
}

export function publicPhotoLabel(item: Pick<PublicAlbumItem, 'id' | 'taken_on' | 'updated_at'>): string {
  return item.taken_on || item.updated_at.slice(0, 10) || item.id;
}
