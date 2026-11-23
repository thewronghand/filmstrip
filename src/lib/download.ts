export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function loadImage(blob: Blob, signal?: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    let finished = false;
    function cleanup() {
      if (finished) return;
      finished = true;
      URL.revokeObjectURL(url);
      image.onload = null; image.onerror = null;
      signal?.removeEventListener('abort', abort);
    }
    function abort() {
      cleanup(); image.removeAttribute('src');
      reject(new DOMException('취소되었습니다.', 'AbortError'));
    }
    image.onload = () => { cleanup(); resolve(image); };
    image.onerror = () => { cleanup(); reject(new Error('이미지를 읽을 수 없습니다.')); };
    if (signal?.aborted) { abort(); return; }
    signal?.addEventListener('abort', abort, { once: true });
    image.src = url;
  });
}
