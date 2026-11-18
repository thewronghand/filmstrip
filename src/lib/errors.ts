// 사용자에게 보이는 오류 문구는 한국어만 쓴다.
// 앱이 직접 만든 한국어 Error는 그대로, Supabase·브라우저가 던진 영어 메시지는 고정 문구로 바꾼다.
export function describeError(error: unknown, fallback = '작업을 완료하지 못했습니다.'): string {
  if (error instanceof TypeError) return '네트워크 요청에 실패했습니다.';
  if (error instanceof Error && /[가-힣]/.test(error.message)) return error.message;
  return fallback;
}
