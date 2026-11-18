import 'server-only';

interface AllowCandidate {
  email?: string | null;
  email_confirmed_at?: string | null;
  app_metadata?: { provider?: unknown } | null;
}

// 허용 계정은 Google로 로그인했고 이메일이 확인된 ALLOWED_EMAIL 하나뿐이다.
// 이메일 문자열만 보면 Email provider로 같은 주소를 가입시켜 통과할 수 있어서 provider·확인 여부까지 본다.
export function isAllowedUser(user: AllowCandidate): boolean {
  const allowed = process.env.ALLOWED_EMAIL?.trim().toLowerCase();
  const email = user.email?.trim().toLowerCase();
  return Boolean(allowed && email && email === allowed && user.email_confirmed_at && user.app_metadata?.provider === 'google');
}
