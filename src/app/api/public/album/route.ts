import { NextResponse } from 'next/server';
import { isProfileSlug } from '@/lib/profile';
import { parsePublicOffset } from '@/lib/public-album';
import { readPublicAlbumPage } from '@/lib/public-album.server';

// 로그인 없이 slug 주인의 공개 사진 목록을 돌려준다(없는 slug는 빈 목록 — 존재 여부를 드러내지 않는다). 표시용 칸만 담은 DB 함수 결과를 그대로 쓴다.
export async function GET(request: Request) {
  const headers = { 'Cache-Control': 'private, no-store' };
  const params = new URL(request.url).searchParams;
  const slug = params.get('slug');
  if (!isProfileSlug(slug)) return NextResponse.json({ error: 'Invalid slug' }, { status: 400, headers });
  const offset = parsePublicOffset(params.get('offset'));
  if (offset === null) return NextResponse.json({ error: 'Invalid offset' }, { status: 400, headers });
  const page = await readPublicAlbumPage(slug, offset);
  if (!page.ok) return NextResponse.json({ error: 'Album unavailable' }, { status: 500, headers });
  return NextResponse.json({ items: page.value }, { headers });
}
