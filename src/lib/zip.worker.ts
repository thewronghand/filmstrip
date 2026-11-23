import { zip } from 'fflate';

// STORE 모드의 CRC 계산과 ZIP 조립을 워커에서 실행한다.
export type ZipEntry = { name: string; data: ArrayBuffer };
export type ZipRequest = { type: 'filmstrip-zip'; entries: ZipEntry[] };
export type ZipResponse = { ready: true } | { data: ArrayBuffer } | { error: string };

export function compressZipEntries(entries: ZipEntry[]): Promise<Uint8Array> {
  const input: Record<string, Uint8Array> = {};
  for (const entry of entries) input[entry.name] = new Uint8Array(entry.data);
  return new Promise((resolve, reject) => {
    zip(input, { level: 0 }, (error, result) => error ? reject(error) : resolve(result));
  });
}

if (!('document' in globalThis) && 'importScripts' in globalThis) {
  const workerScope = globalThis as unknown as {
    addEventListener: (type: 'message', listener: (event: MessageEvent<ZipRequest>) => void) => void;
    postMessage: (message: ZipResponse, transfer?: Transferable[]) => void;
  };
  workerScope.addEventListener('message', (event) => {
    if (event.data.type !== 'filmstrip-zip') return;
    void compressZipEntries(event.data.entries).then((bytes) => {
      const data = bytes.buffer as ArrayBuffer;
      workerScope.postMessage({ data }, [data]);
    }).catch((error: unknown) => workerScope.postMessage({ error: error instanceof Error ? error.message : 'ZIP을 만들지 못했습니다.' }));
  });
  workerScope.postMessage({ ready: true });
}
