import { NextResponse } from 'next/server';
import { isMissingFunction, parsePublicOffset, PUBLIC_ALBUM_PAGE_SIZE, type PublicAlbumItem } from '@/lib/public-album';
import { createClient } from '@/lib/supabase/server';

// 로그인 없이 공개 사진 목록을 돌려준다. 표시용 칸만 담은 DB 함수 결과를 그대로 쓴다.
export async function GET(request: Request) {
  const headers = { 'Cache-Control': 'private, no-store' };
  const offset = parsePublicOffset(new URL(request.url).searchParams.get('offset'));
  if (offset === null) return NextResponse.json({ error: 'Invalid offset' }, { status: 400, headers });
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('public_album_page', { p_offset: offset, p_limit: PUBLIC_ALBUM_PAGE_SIZE });
    if (isMissingFunction(error)) return NextResponse.json({ items: [] }, { headers });
    if (error) return NextResponse.json({ error: 'Album unavailable' }, { status: 500, headers });
    const items = ((data ?? []) as PublicAlbumItem[]).map((item) => ({
      id: item.id, updated_at: item.updated_at, taken_on: item.taken_on ?? null,
      thumbnail_width: item.thumbnail_width, thumbnail_height: item.thumbnail_height,
      rendered_width: item.rendered_width, rendered_height: item.rendered_height, placeholder: item.placeholder ?? null,
    }));
    return NextResponse.json({ items }, { headers });
  } catch { return NextResponse.json({ error: 'Album unavailable' }, { status: 500, headers }); }
}
