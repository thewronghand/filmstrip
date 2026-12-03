import { disableGlowColumn, glowColumnAvailable, isMissingGlowColumn } from '@/lib/album-glow';
import { disablePlaceholderColumn, isMissingPlaceholderColumn, placeholderColumnAvailable } from '@/lib/album-placeholder';

// 0004 마이그레이션 전 DB에는 is_public 칸이 없다 — 그 칸 없이 읽고 쓰고, 모든 사진을 공개로 취급한다.
let columnAvailable = true;

export function publicColumnAvailable(): boolean { return columnAvailable; }
export function disablePublicColumn(): void { columnAvailable = false; }

export function isMissingPublicColumn(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown; message?: unknown };
  return (candidate.code === '42703' || candidate.code === 'PGRST204')
    && typeof candidate.message === 'string' && /\bis_public\b/i.test(candidate.message);
}

/** 선택 칸(placeholder·is_public·glow)이 없다는 오류면 그 칸을 이 세션 동안 끄고 다시 실행한다. */
export async function retryWithoutMissingColumns<T extends { error: unknown }>(run: () => PromiseLike<T>): Promise<T> {
  let result = await run();
  for (let attempt = 0; attempt < 3; attempt++) {
    if (glowColumnAvailable() && isMissingGlowColumn(result.error)) disableGlowColumn();
    else if (placeholderColumnAvailable() && isMissingPlaceholderColumn(result.error)) disablePlaceholderColumn();
    else if (publicColumnAvailable() && isMissingPublicColumn(result.error)) disablePublicColumn();
    else break;
    result = await run();
  }
  return result;
}
