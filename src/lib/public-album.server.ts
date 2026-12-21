import 'server-only';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { isMissingFunction, isPublicObjectKey, isUuid, PUBLIC_ALBUM_PAGE_SIZE, type PublicAlbumItem, type PublicImageKind } from '@/lib/public-album';
import { parseGlow } from '@/lib/glow';
import { isProfileSlug } from '@/lib/profile';
import { DOWNLOAD_EXPIRES_IN } from '@/lib/r2-validation';
import { getR2Bucket, getR2Client } from '@/lib/r2.server';
import { createClient } from '@/lib/supabase/server';

// 공개 앨범 서버 쪽 조회·서명 — 공개 라우트(/api/public/*)와 첫 화면 서버 렌더가 같은 함수를 쓴다.
export type PublicResult<T> = { ok: true; value: T } | { ok: false; error: 'album' | 'storage' };

/**
 * slug 주인의 공개 사진 한 페이지. 표시용 칸만 담은 DB 함수 결과를 그대로 쓴다(함수가 없으면 빈 앨범). glow는 검사를 통과한 값만.
 * 없는 slug도 빈 앨범이다(DB 함수가 빈 결과를 준다 — 존재 여부를 드러내지 않는다). slug 형식은 부르는 쪽이 검사한다.
 */
export async function readPublicAlbumPage(slug: string, offset: number): Promise<PublicResult<PublicAlbumItem[]>> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('public_album_page', { p_slug: slug, p_offset: offset, p_limit: PUBLIC_ALBUM_PAGE_SIZE });
    if (isMissingFunction(error)) return { ok: true, value: [] };
    if (error) return { ok: false, error: 'album' };
    const items = ((data ?? []) as (Omit<PublicAlbumItem, 'glow'> & { glow?: unknown })[]).map((item) => ({
      id: item.id, updated_at: item.updated_at, taken_on: item.taken_on ?? null,
      thumbnail_width: item.thumbnail_width, thumbnail_height: item.thumbnail_height,
      rendered_width: item.rendered_width, rendered_height: item.rendered_height, placeholder: item.placeholder ?? null,
      glow: parseGlow(item.glow),
    }));
    return { ok: true, value: items };
  } catch { return { ok: false, error: 'album' }; }
}

/**
 * slug 주인의 공개 사진 썸네일·완성본만 서명한다(ids는 검증된 1~100개 uuid). 결과에는 키를 넣지 않고, 비공개와 없는 id는 똑같이 빠진다.
 * 제약: 서명 URL은 철회할 수 없다 — 사진을 비공개로 바꿔도 이미 발급된 URL은 만료(DOWNLOAD_EXPIRES_IN, 60분)까지 유효하다.
 */
export async function signPublicImageUrls(slug: string, ids: string[], kind: PublicImageKind): Promise<PublicResult<{ id: string; url: string }[]>> {
  let rows: { id: string; object_key: string }[];
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('public_photo_keys', { p_slug: slug, p_ids: ids, p_kind: kind });
    if (isMissingFunction(error)) return { ok: true, value: [] };
    if (error) return { ok: false, error: 'album' };
    rows = (data ?? []) as { id: string; object_key: string }[];
  } catch { return { ok: false, error: 'album' }; }
  const requested = new Set(ids);
  const signable = rows.filter((row) => isUuid(row.id) && requested.has(row.id.toLowerCase()) && isPublicObjectKey(row.object_key, kind));
  try {
    const urls = await Promise.all(signable.map(async (row) => ({
      id: row.id,
      url: await getSignedUrl(getR2Client(), new GetObjectCommand({ Bucket: getR2Bucket(), Key: row.object_key }), { expiresIn: DOWNLOAD_EXPIRES_IN }),
    })));
    return { ok: true, value: urls };
  } catch { return { ok: false, error: 'storage' }; }
}

/** 페이지 판정용 공개 프로필(slug·홈 여부만). slug가 null이면 홈 프로필. 없으면 null, 조회 실패는 ok: false. */
export async function readPublicProfile(slug: string | null): Promise<PublicResult<{ slug: string; isHome: boolean } | null>> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('public_profile', { p_slug: slug });
    if (isMissingFunction(error)) return { ok: true, value: null };
    if (error) return { ok: false, error: 'album' };
    const row = ((data ?? []) as { slug?: unknown; is_home?: unknown }[])[0];
    if (!row || !isProfileSlug(row.slug)) return { ok: true, value: null };
    return { ok: true, value: { slug: row.slug, isHome: row.is_home === true } };
  } catch { return { ok: false, error: 'album' }; }
}
