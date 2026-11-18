import { PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { NextResponse } from 'next/server';
import { getR2Bucket, getR2Client } from '@/lib/r2.server';
import { imageExtension, isStorageKind, UPLOAD_EXPIRES_IN, validUploadSize } from '@/lib/r2-validation';
import { getAuthorizedUser } from '@/lib/supabase/auth';

export async function POST(request: Request) {
  const auth = await getAuthorizedUser();
  const headers = { 'Cache-Control': 'private, no-store' };
  if (auth.status !== 200) return NextResponse.json({ error: auth.status === 403 ? 'Forbidden' : 'Unauthorized' }, { status: auth.status, headers });
  let input: unknown;
  try { input = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400, headers }); }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return NextResponse.json({ error: 'Invalid request' }, { status: 400, headers });
  const { kind, contentType, bytes } = input as Record<string, unknown>;
  if (!isStorageKind(kind) || !validUploadSize(kind, bytes)) return NextResponse.json({ error: 'Invalid upload' }, { status: 400, headers });
  const extension = imageExtension(kind, contentType);
  if (!extension || typeof contentType !== 'string') return NextResponse.json({ error: 'Invalid upload' }, { status: 400, headers });

  const key = `${auth.user.id}/${kind}/${crypto.randomUUID()}.${extension}`;
  let url: string;
  try {
    const command = new PutObjectCommand({ Bucket: getR2Bucket(), Key: key, ContentType: contentType, ContentLength: bytes });
    url = await getSignedUrl(getR2Client(), command, {
      expiresIn: UPLOAD_EXPIRES_IN,
      signableHeaders: new Set(['content-type', 'content-length']),
    });
  } catch { return NextResponse.json({ error: 'Storage unavailable' }, { status: 500, headers }); }
  return NextResponse.json({ key, url, expiresIn: UPLOAD_EXPIRES_IN }, { headers });
}
