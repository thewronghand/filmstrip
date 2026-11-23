import { Zip, ZipPassThrough } from 'fflate';

export type ZipRequest = { type: 'add'; name: string; data: ArrayBuffer } | { type: 'end' };
export type ZipResponse = { type: 'ready' } | { type: 'chunk'; data: ArrayBuffer; payload: boolean } | { type: 'added' } | { type: 'done' } | { type: 'error'; message: string };

interface ZipWorkerScope {
  addEventListener: (type: 'message', listener: (event: MessageEvent<ZipRequest>) => void) => void;
  postMessage: (message: ZipResponse, transfer?: Transferable[]) => void;
}

// 워커는 한 장씩 받아 STORE 방식으로 내보내며 완성된 청크의 소유권을 메인으로 넘긴다.
export function startZipWorker(scope: ZipWorkerScope) {
  let input: Uint8Array | undefined;
  const zip = new Zip((error, chunk, final) => {
    if (error) { scope.postMessage({ type: 'error', message: error.message }); return; }
    const payload = chunk === input;
    const data = chunk.byteOffset === 0 && chunk.byteLength === chunk.buffer.byteLength
      ? chunk.buffer as ArrayBuffer : chunk.slice().buffer as ArrayBuffer;
    scope.postMessage({ type: 'chunk', data, payload }, [data]);
    if (final) scope.postMessage({ type: 'done' });
  });
  scope.addEventListener('message', (event) => {
    try {
      if (event.data.type === 'end') { zip.end(); return; }
      input = new Uint8Array(event.data.data);
      const entry = new ZipPassThrough(event.data.name);
      zip.add(entry);
      entry.push(input, true);
      input = undefined;
      scope.postMessage({ type: 'added' });
    } catch (error) {
      input = undefined;
      scope.postMessage({ type: 'error', message: error instanceof Error ? error.message : 'ZIP을 만들지 못했습니다.' });
    }
  });
  scope.postMessage({ type: 'ready' });
}

if (!('document' in globalThis) && 'importScripts' in globalThis) startZipWorker(globalThis as unknown as ZipWorkerScope);
