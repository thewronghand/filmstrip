import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { NextResponse } from 'next/server';
import { isMissingFunction, isPublicObjectKey, isUuid, parsePublicImageRequest } from '@/lib/public-album';
import { DOWNLOAD_EXPIRES_IN } from '@/lib/r2-validation';
import { getR2Bucket, getR2Client } from '@/lib/r2.server';
import { createClient } from '@/lib/supabase/server';

// 로그인 없이 공개 사진의 썸네일·완성본만 서명한다. 라우트 응답에는 키를 넣지 않고, 비공개와 없는 id는 똑같이 빠진다.
// 제약: 서명 URL은 철회할 수 없다 — 사진을 비공개로 바꿔도 이미 발급된 URL은 만료(DOWNLOAD_EXPIRES_IN, 60분)까지 유효하다.
//   급하면 그 사진을 다시 저장해 객체 키를 바꾼다(이전 객체는 저장 때 지워진다. 편집 내용이 그대로면 저장이 건너뛰어지므로 내용을 바꾸거나 삭제한다).
// 제약: 요청 횟수 제한이 없다 — 개인 앱이라 받아들인 위험(LOW).
export async function POST(request: Request) {
  const headers = { 'Cache-Control': 'private, no-store' };
  let input: unknown;
  try { input = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400, headers }); }
  const parsed = parsePublicImageRequest(input);
  if (!parsed) return NextResponse.json({ error: 'Invalid request' }, { status: 400, headers });
  let rows: { id: string; object_key: string }[];
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('public_photo_keys', { p_ids: parsed.ids, p_kind: parsed.kind });
    if (isMissingFunction(error)) return NextResponse.json({ urls: [] }, { headers });
    if (error) return NextResponse.json({ error: 'Album unavailable' }, { status: 500, headers });
    rows = (data ?? []) as { id: string; object_key: string }[];
  } catch { return NextResponse.json({ error: 'Album unavailable' }, { status: 500, headers }); }
  const requested = new Set(parsed.ids);
  const signable = rows.filter((row) => isUuid(row.id) && requested.has(row.id.toLowerCase()) && isPublicObjectKey(row.object_key, parsed.kind));
  let urls: { id: string; url: string }[];
  try {
    urls = await Promise.all(signable.map(async (row) => ({
      id: row.id,
      url: await getSignedUrl(getR2Client(), new GetObjectCommand({ Bucket: getR2Bucket(), Key: row.object_key }), { expiresIn: DOWNLOAD_EXPIRES_IN }),
    })));
  } catch { return NextResponse.json({ error: 'Storage unavailable' }, { status: 500, headers }); }
  return NextResponse.json({ urls }, { headers });
}
