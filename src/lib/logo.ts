import { loadImage } from '@/lib/download';

// The Blob-backed image keeps its original colors and alpha without a remote canvas source.
export async function loadLogo(blob: Blob): Promise<HTMLImageElement> {
  return loadImage(blob);
}
