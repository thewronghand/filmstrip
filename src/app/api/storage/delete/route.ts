import { DeleteObjectCommand } from '@aws-sdk/client-s3';
import { NextResponse } from 'next/server';
import { getR2Bucket, getR2Client } from '@/lib/r2.server';
import { ownsStorageKey, validKeyList } from '@/lib/r2-validation';
import { getAuthorizedUser } from '@/lib/supabase/auth';

export async function POST(request: Request) {
  const auth = await getAuthorizedUser();
  const headers = { 'Cache-Control': 'private, no-store' };
  if (auth.status !== 200) return NextResponse.json({ error: auth.status === 403 ? 'Forbidden' : 'Unauthorized' }, { status: auth.status, headers });
  let input: unknown;
  try { input = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400, headers }); }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return NextResponse.json({ error: 'Invalid request' }, { status: 400, headers });
  const { keys } = input as Record<string, unknown>;
  if (!validKeyList(keys)) return NextResponse.json({ error: 'Invalid keys' }, { status: 400, headers });
  if (!keys.every((key) => ownsStorageKey(auth.user.id, key))) return NextResponse.json({ error: 'Forbidden key' }, { status: 403, headers });
  try {
    // DeleteObjects adds a checksum header that R2 may not support; single deletes avoid it.
    const results = await Promise.allSettled(keys.map((Key) => getR2Client().send(new DeleteObjectCommand({ Bucket: getR2Bucket(), Key }))));
    if (results.some((result) => result.status === 'rejected')) return NextResponse.json({ error: 'Delete failed' }, { status: 502, headers });
    return NextResponse.json({ deleted: true }, { headers });
  } catch { return NextResponse.json({ error: 'Delete failed' }, { status: 502, headers }); }
}
