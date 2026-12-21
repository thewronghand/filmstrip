import 'server-only';

interface AllowCandidate {
  email?: string | null;
  email_confirmed_at?: string | null;
  app_metadata?: { provider?: unknown } | null;
}

/** 허용 이메일 목록. ALLOWED_EMAILS(쉼표 구분)가 없거나 비었으면 예전 ALLOWED_EMAIL 하나를 쓴다(기존 배포 호환). */
export function allowedEmails(): string[] {
  const raw = process.env.ALLOWED_EMAILS?.trim() || process.env.ALLOWED_EMAIL || '';
  return raw.split(',').map((email) => email.trim().toLowerCase()).filter(Boolean);
}

// 허용 계정은 Google로 로그인했고 이메일이 확인된 허용 목록의 계정뿐이다.
// 이메일 문자열만 보면 Email provider로 같은 주소를 가입시켜 통과할 수 있어서 provider·확인 여부까지 본다.
export function isAllowedUser(user: AllowCandidate): boolean {
  const email = user.email?.trim().toLowerCase();
  return Boolean(email && allowedEmails().includes(email) && user.email_confirmed_at && user.app_metadata?.provider === 'google');
}
