import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { isAllowedUser } from '@/lib/supabase/allowed';

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll() { return request.cookies.getAll(); },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        const previousResponse = response;
        response = NextResponse.next({ request });
        for (const cookie of previousResponse.cookies.getAll()) response.cookies.set(cookie);
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
      },
    },
  });

  const { data: { user } } = await supabase.auth.getUser();
  // API handlers perform the same check themselves so they can return 403.
  // 앨범 페이지(`/`·`/u/<slug>`)에서는 허용되지 않은 계정을 로그아웃시키고 같은 페이지로 돌려보낸다.
  const { pathname } = request.nextUrl;
  if ((pathname === '/' || pathname.startsWith('/u/')) && user && !isAllowedUser(user)) {
    await supabase.auth.signOut({ scope: 'local' });
    const destination = new URL(pathname, request.url);
    destination.searchParams.set('auth_error', 'forbidden');
    const redirect = NextResponse.redirect(destination);
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    redirect.headers.set('Cache-Control', 'private, no-store');
    return redirect;
  }
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|woff2?)$).*)'],
};
