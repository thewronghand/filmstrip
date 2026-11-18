import { NextResponse } from 'next/server';
import { getAuthorizedUser } from '@/lib/supabase/auth';

export async function GET() {
  const result = await getAuthorizedUser();
  return NextResponse.json({ authenticated: result.status === 200 }, {
    status: result.status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}
