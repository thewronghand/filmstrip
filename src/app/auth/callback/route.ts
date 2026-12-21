import { NextResponse, type NextRequest } from 'next/server';
import { LOGIN_NEXT_COOKIE, safeNextPath } from '@/lib/profile';
import { isAllowedUser } from '@/lib/supabase/allowed';
import { createClient } from '@/lib/supabase/server';

// 로그인을 시작한 페이지(브라우저가 남긴 쿠키)로 돌아간다. `/`·`/u/<slug>`만 받고(열린 리다이렉트 방지) 쿠키는 지운다.
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  const destination = new URL(safeNextPath(request.cookies.get(LOGIN_NEXT_COOKIE)?.value), request.url);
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
  response.cookies.set(LOGIN_NEXT_COOKIE, '', { path: '/', maxAge: 0 });
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
