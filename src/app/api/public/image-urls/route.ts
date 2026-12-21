import { NextResponse } from 'next/server';
import { parsePublicImageRequest } from '@/lib/public-album';
import { signPublicImageUrls } from '@/lib/public-album.server';

// 로그인 없이 slug 주인의 공개 사진의 썸네일·완성본만 서명한다. 라우트 응답에는 키를 넣지 않고, 비공개와 없는 id는 똑같이 빠진다.
// 제약: 서명 URL은 철회할 수 없다 — 사진을 비공개로 바꿔도 이미 발급된 URL은 만료(DOWNLOAD_EXPIRES_IN, 60분)까지 유효하다.
//   급하면 그 사진을 다시 저장해 객체 키를 바꾼다(이전 객체는 저장 때 지워진다. 편집 내용이 그대로면 저장이 건너뛰어지므로 내용을 바꾸거나 삭제한다).
// 제약: 요청 횟수 제한이 없다 — 개인 앱이라 받아들인 위험(LOW).
export async function POST(request: Request) {
  const headers = { 'Cache-Control': 'private, no-store' };
  let input: unknown;
  try { input = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400, headers }); }
  const parsed = parsePublicImageRequest(input);
  if (!parsed) return NextResponse.json({ error: 'Invalid request' }, { status: 400, headers });
  const signed = await signPublicImageUrls(parsed.slug, parsed.ids, parsed.kind);
  if (!signed.ok) return NextResponse.json({ error: signed.error === 'storage' ? 'Storage unavailable' : 'Album unavailable' }, { status: 500, headers });
  return NextResponse.json({ urls: signed.value }, { headers });
}
