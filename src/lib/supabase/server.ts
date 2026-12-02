import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

// 라우트 핸들러(쿠키 쓰기 가능)와 첫 화면 서버 컴포넌트가 함께 쓴다.
export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll() { return cookieStore.getAll(); },
      setAll(cookiesToSet) {
        // 서버 컴포넌트에서는 쿠키를 쓸 수 없어 예외가 난다 — 세션 갱신·허용 안 된 계정 로그아웃은 proxy가 같은 요청에서 먼저 처리한다.
        try { for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options); } catch { /* 서버 컴포넌트 렌더 중 */ }
      },
    },
  });
}
