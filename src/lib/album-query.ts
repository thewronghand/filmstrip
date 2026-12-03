import type { SupabaseClient } from '@supabase/supabase-js';
import type { AlbumItem } from '@/lib/album-gallery';
import { glowColumnAvailable, isMissingGlowColumn } from '@/lib/album-glow';
import { isMissingPlaceholderColumn, placeholderColumnAvailable } from '@/lib/album-placeholder';
import { parseGlow } from '@/lib/glow';
import { isMissingPublicColumn, publicColumnAvailable, retryWithoutMissingColumns } from '@/lib/album-visibility';

// 내 앨범 조회 — 브라우저(앨범 격자)와 서버(첫 화면 렌더)가 같은 쿼리를 쓴다. 클라이언트만 다르고 RLS는 그대로다.
export const ALBUM_PAGE_SIZE = 30;
const BASE_ALBUM_COLUMNS = 'id,updated_at,taken_on,original_key,rendered_key,thumbnail_key,thumbnail_width,thumbnail_height,original_filename,camera_id,film_id,iso,aperture,shutter,slot_overrides';

/** 선택 칸(0003 placeholder·0004 is_public·0007 glow)을 읽을지 */
interface AlbumColumnState { isPublic: boolean; placeholder: boolean; glow: boolean }
function albumColumnsFor(state: AlbumColumnState): string {
  return `${BASE_ALBUM_COLUMNS}${state.isPublic ? ',is_public' : ''}${state.placeholder ? ',placeholder' : ''}${state.glow ? ',glow' : ''}`;
}
// 브라우저: 0003·0004·0007 미적용 DB에서는 없는 칸을 이 세션 동안 빼고 읽는다(모듈 전역 플래그)
export function albumColumns(): string {
  return albumColumnsFor({ isPublic: publicColumnAvailable(), placeholder: placeholderColumnAvailable(), glow: glowColumnAvailable() });
}
// glow는 DB 값을 믿지 않고 검사한 값만 쓴다(형식이 틀리면 없는 것으로)
export function normalizeAlbumItem(item: AlbumItem): AlbumItem {
  return { ...item, placeholder: item.placeholder ?? null, is_public: item.is_public ?? true, glow: parseGlow(item.glow) };
}
function pageQuery(client: SupabaseClient, columns: string, offset: number) {
  return client.from('photos').select(columns)
    .order('updated_at', { ascending: false }).order('id', { ascending: false }).range(offset, offset + ALBUM_PAGE_SIZE - 1);
}

/** 브라우저용 — 없는 칸을 만나면 모듈 전역 플래그를 끄고 다시 읽는다. */
export async function queryAlbumPage(client: SupabaseClient, offset: number): Promise<AlbumItem[]> {
  const { data, error } = await retryWithoutMissingColumns(() => pageQuery(client, albumColumns(), offset));
  if (error) throw error;
  return (data as unknown as AlbumItem[]).map(normalizeAlbumItem);
}

/**
 * 서버용 — 요청마다 새 상태에서 판단한다. 모듈 전역 플래그는 서버에선 프로세스 전체(모든 요청)에 공유되므로 읽지도 끄지도 않는다.
 * 없는 칸 처리 순서는 브라우저(retryWithoutMissingColumns)와 같다.
 */
export async function queryAlbumPageForRequest(client: SupabaseClient, offset: number): Promise<AlbumItem[]> {
  const state: AlbumColumnState = { isPublic: true, placeholder: true, glow: true };
  let result = await pageQuery(client, albumColumnsFor(state), offset);
  for (let attempt = 0; attempt < 3; attempt++) {
    if (state.glow && isMissingGlowColumn(result.error)) state.glow = false;
    else if (state.placeholder && isMissingPlaceholderColumn(result.error)) state.placeholder = false;
    else if (state.isPublic && isMissingPublicColumn(result.error)) state.isPublic = false;
    else break;
    result = await pageQuery(client, albumColumnsFor(state), offset);
  }
  if (result.error) throw result.error;
  return (result.data as unknown as AlbumItem[]).map(normalizeAlbumItem);
}
