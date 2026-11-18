import { NextResponse, type NextRequest } from 'next/server';
import { isAllowedUser } from '@/lib/supabase/allowed';
import { createClient } from '@/lib/supabase/server';

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  const destination = new URL('/', request.url);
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
