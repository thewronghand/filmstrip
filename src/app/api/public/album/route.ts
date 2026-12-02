import { NextResponse } from 'next/server';
import { parsePublicOffset } from '@/lib/public-album';
import { readPublicAlbumPage } from '@/lib/public-album.server';

// 로그인 없이 공개 사진 목록을 돌려준다. 표시용 칸만 담은 DB 함수 결과를 그대로 쓴다.
export async function GET(request: Request) {
  const headers = { 'Cache-Control': 'private, no-store' };
  const offset = parsePublicOffset(new URL(request.url).searchParams.get('offset'));
  if (offset === null) return NextResponse.json({ error: 'Invalid offset' }, { status: 400, headers });
  const page = await readPublicAlbumPage(offset);
  if (!page.ok) return NextResponse.json({ error: 'Album unavailable' }, { status: 500, headers });
  return NextResponse.json({ items: page.value }, { headers });
}
