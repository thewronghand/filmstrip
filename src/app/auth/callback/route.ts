import { NextResponse, type NextRequest } from 'next/server';
import { safeNextPath } from '@/lib/profile';
import { isAllowedUser } from '@/lib/supabase/allowed';
import { createClient } from '@/lib/supabase/server';

// 로그인을 시작한 페이지(next)로 돌아간다. next는 `/`·`/u/<slug>`만 받는다(열린 리다이렉트 방지).
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  const destination = new URL(safeNextPath(request.nextUrl.searchParams.get('next')), request.url);
  if (!code) destination.searchParams.set('auth_error', 'login');
  else {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) destination.searchParams.set('auth_error', 'login');
    else {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) {
        await supabase.auth.signOut({ scope: 'local' });
        destination.searchParams.set('auth_error', 'login');
      } else if (!isAllowedUser(user)) {
        await supabase.auth.signOut({ scope: 'local' });
        destination.searchParams.set('auth_error', 'forbidden');
      }
    }
  }
  const response = NextResponse.redirect(destination);
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
