import type { Glow } from '@/lib/glow';
import { glowFromImage, whenIdle } from '@/lib/glow-image';
import { createClient } from '@/lib/supabase/browser';

// photos.glow(0007) 칸 — album-placeholder.ts와 같은 패턴: 칸 없음 감지·이 세션 동안 끄기·내 앨범 백필 큐.
let columnAvailable = true;
const attemptedIds = new Set<string>();
let backfillQueue = Promise.resolve();

export function glowColumnAvailable(): boolean { return columnAvailable; }
export function disableGlowColumn(): void { columnAvailable = false; }

export function isMissingGlowColumn(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown; message?: unknown };
  return (candidate.code === '42703' || candidate.code === 'PGRST204')
    && typeof candidate.message === 'string' && /\bglow\b/i.test(candidate.message);
}

/**
 * 썸네일이 로드됐는데 glow가 없는 내 사진을 계산해 채운다(사진당 1회 시도, 순차, RLS 그대로).
 * 캔버스가 tainted면 건너뛴다. 저장에 성공하면 onSaved로 화면 상태를 갱신한다(다음 로딩부터 쓰인다).
 */
export function backfillAlbumGlow(item: { id: string; glow?: Glow | null; thumbnail_key: string }, image: HTMLImageElement, onSaved?: (id: string, glow: Glow) => void): void {
  if (!columnAvailable || item.glow || attemptedIds.has(item.id)) return;
  attemptedIds.add(item.id);
  // 계산(캔버스 읽기·k-평균)은 큐 차례가 오고 브라우저가 한가할 때 — 썸네일이 한꺼번에 로드될 때 메인 스레드를 막지 않게
  backfillQueue = backfillQueue.then(() => new Promise<void>((resolve) => { whenIdle(resolve); })).then(async () => {
    if (!columnAvailable) return;
    // 그 사이 이미지가 다른 주소로 바뀌었거나 비었으면 건너뛴다(다음 세션에서 다시)
    if (!image.complete || !image.naturalWidth) return;
    const glow = glowFromImage(image, image.naturalWidth, image.naturalHeight);
    if (!glow) return;
    try {
      const { data, error } = await createClient().from('photos').update({ glow }).eq('id', item.id)
        .eq('thumbnail_key', item.thumbnail_key).is('glow', null).select('id');
      if (isMissingGlowColumn(error)) { disableGlowColumn(); return; }
      if (!error && Array.isArray(data) && data.length) onSaved?.(item.id, glow);
    } catch { /* 다음 페이지 세션에서 다시 시도한다 */ }
  });
}
