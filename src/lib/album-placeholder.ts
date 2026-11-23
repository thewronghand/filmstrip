import { createClient } from '@/lib/supabase/browser';

const TARGET_DATA_URL_LENGTH = 1024;
const MAX_DATA_URL_LENGTH = 2048;
let columnAvailable = true;
const attemptedIds = new Set<string>();
let backfillQueue = Promise.resolve();

export function placeholderColumnAvailable(): boolean { return columnAvailable; }
export function disablePlaceholderColumn(): void { columnAvailable = false; }

export function isMissingPlaceholderColumn(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown; message?: unknown };
  return (candidate.code === '42703' || candidate.code === 'PGRST204')
    && typeof candidate.message === 'string' && /\bplaceholder\b/i.test(candidate.message);
}

/** Encodes the already rendered image; a tainted canvas or an oversized result is optional. */
export function createAlbumPlaceholder(source: CanvasImageSource, width: number, height: number, canvas = document.createElement('canvas')): string | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  let best: string | null = null;
  try {
    for (const maximum of [24, 16, 12]) {
      const scale = Math.min(1, maximum / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext('2d');
      if (!context) return null;
      context.imageSmoothingQuality = 'high';
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/jpeg', 0.25);
      if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(data)) return null;
      if (!best || data.length < best.length) best = data;
      if (data.length < TARGET_DATA_URL_LENGTH) return data;
    }
    return best && best.length <= MAX_DATA_URL_LENGTH ? best : null;
  } catch {
    // A cross-origin image may be visible but forbidden as a canvas source.
    return null;
  } finally {
    canvas.width = 1; canvas.height = 1;
  }
}

export function backfillAlbumPlaceholder(item: { id: string; placeholder: string | null; thumbnail_key: string }, image: HTMLImageElement): void {
  if (!columnAvailable || item.placeholder !== null || attemptedIds.has(item.id)) return;
  attemptedIds.add(item.id);
  const placeholder = createAlbumPlaceholder(image, image.naturalWidth, image.naturalHeight);
  if (!placeholder) return;
  backfillQueue = backfillQueue.then(async () => {
    if (!columnAvailable) return;
    try {
      const { error } = await createClient().from('photos').update({ placeholder }).eq('id', item.id)
        .eq('thumbnail_key', item.thumbnail_key).is('placeholder', null);
      if (isMissingPlaceholderColumn(error)) disablePlaceholderColumn();
    } catch { /* Backfill is retried on a later page session. */ }
  });
}
