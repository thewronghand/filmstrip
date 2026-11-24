import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { NextResponse } from 'next/server';
import { getR2Bucket, getR2Client } from '@/lib/r2.server';
import { DOWNLOAD_EXPIRES_IN, ownsStorageKey, validKeyList } from '@/lib/r2-validation';
import { getAuthorizedUser } from '@/lib/supabase/auth';

export async function POST(request: Request) {
  const auth = await getAuthorizedUser();
  const headers = { 'Cache-Control': 'private, no-store' };
  if (auth.status !== 200) return NextResponse.json({ error: auth.status === 403 ? 'Forbidden' : 'Unauthorized' }, { status: auth.status, headers });
  let input: unknown;
  try { input = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400, headers }); }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return NextResponse.json({ error: 'Invalid request' }, { status: 400, headers });
  const { keys, filename } = input as Record<string, unknown>;
  if (!validKeyList(keys)) return NextResponse.json({ error: 'Invalid keys' }, { status: 400, headers });
  if (!keys.every((key) => ownsStorageKey(auth.user.id, key))) return NextResponse.json({ error: 'Forbidden key' }, { status: 403, headers });
  if (filename !== undefined && (typeof filename !== 'string' || !filename.trim() || filename.length > 200 || /[\u0000-\u001f\u007f]/.test(filename))) {
    return NextResponse.json({ error: 'Invalid filename' }, { status: 400, headers });
  }
  let disposition: string | undefined;
  try {
    if (typeof filename === 'string') disposition = `attachment; filename*=UTF-8''${encodeURIComponent(filename).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)}`;
  } catch { return NextResponse.json({ error: 'Invalid filename' }, { status: 400, headers }); }
  let urls: { key: string; url: string }[];
  try {
    urls = await Promise.all(keys.map(async (key) => ({
      key,
      url: await getSignedUrl(getR2Client(), new GetObjectCommand({ Bucket: getR2Bucket(), Key: key, ResponseContentDisposition: disposition,
        // 표시용(파일명 없음)은 같은 서명 URL을 재사용할 때 브라우저 캐시에서 바로 뜨게 한다. 키는 저장마다 바뀌어 immutable이 안전하다.
        ResponseCacheControl: disposition ? undefined : `private, max-age=${DOWNLOAD_EXPIRES_IN}, immutable` }), { expiresIn: DOWNLOAD_EXPIRES_IN }),
    })));
  } catch { return NextResponse.json({ error: 'Storage unavailable' }, { status: 500, headers }); }
  return NextResponse.json({ urls, expiresIn: DOWNLOAD_EXPIRES_IN }, { headers });
}
