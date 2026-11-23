import * as fflate from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ downloadBlob: vi.fn(), zip: vi.fn() }));
vi.mock('@/lib/download', () => ({ downloadBlob: mocks.downloadBlob }));
vi.mock('fflate', async (importOriginal) => {
  const original = await importOriginal<typeof import('fflate')>();
  mocks.zip.mockImplementation(original.zip);
  return { ...original, zip: mocks.zip };
});
import { createExportBundle, createZip, exportBatch, startBatchSave, uniqueExportNames, zipFilename, type ExportBundle } from '@/lib/batch-export';

const makeBundle = (count: number): ExportBundle => ({
  files: Array.from({ length: count }, (_, index) => new File([`${index}`], `photo-${index}.jpg`, { type: 'image/jpeg' })),
  zipName: 'filmstrip-test.zip',
});
const device = (userAgent: string, share: ReturnType<typeof vi.fn>, canShare = vi.fn(() => true)) => {
  vi.stubGlobal('navigator', { userAgent, platform: 'test', maxTouchPoints: 0, share, canShare });
  return canShare;
};
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks(); });

describe('ZIP creation', () => {
  it('deduplicates names without treating extensions or filename case as distinct', () => {
    expect(uniqueExportNames(['a.jpg', 'a.png', 'A.JPG', 'a-2.jpg', 'a.jpg', '/.png'])).toEqual([
      'a-filmstrip.jpg', 'a-filmstrip-2.jpg', 'A-filmstrip-3.jpg', 'a-2-filmstrip.jpg', 'a-filmstrip-4.jpg', '_-filmstrip.jpg',
    ]);
  });
  it('uses the asynchronous ZIP API and stores JPEG bytes without compression', async () => {
    const zip = mocks.zip;
    const bundle = createExportBundle([{ name: 'one.jpg', blob: new Blob(['first']) }, { name: 'one.png', blob: new Blob(['second']) }]);
    expect(zip).not.toHaveBeenCalled();
    expect(bundle.files.map((file) => file.name)).toEqual(['one-filmstrip.jpg', 'one-filmstrip-2.jpg']);
    const archive = await createZip(bundle.files);
    expect(zip).toHaveBeenCalledOnce();
    const bytes = new Uint8Array(await archive.arrayBuffer());
    expect(bytes[8]).toBe(0); expect(bytes[9]).toBe(0);
    const entries = fflate.unzipSync(bytes);
    expect(new TextDecoder().decode(entries['one-filmstrip.jpg'])).toBe('first');
    expect(new TextDecoder().decode(entries['one-filmstrip-2.jpg'])).toBe('second');
    expect(zipFilename(new Date(2026, 10, 23, 7, 5))).toBe('filmstrip-20261123-0705.zip');
  });
  it('transfers ZIP inputs to the worker and terminates it after its response', async () => {
    class FakeWorker {
      static instances: FakeWorker[] = [];
      onmessage: ((event: { data: { ready: true } | { data: ArrayBuffer } }) => void) | null = null;
      onerror: (() => void) | null = null;
      onmessageerror: (() => void) | null = null;
      terminate = vi.fn();
      postMessage = vi.fn((message: { entries: { name: string; data: ArrayBuffer }[] }, transfers: ArrayBuffer[]) => {
        expect(transfers).toEqual(message.entries.map((entry) => entry.data));
        const input = Object.fromEntries(message.entries.map((entry) => [entry.name, new Uint8Array(entry.data)]));
        const data = fflate.zipSync(input, { level: 0 }).buffer as ArrayBuffer;
        queueMicrotask(() => this.onmessage?.({ data: { data } }));
      });
      constructor() {
        FakeWorker.instances.push(this);
        queueMicrotask(() => this.onmessage?.({ data: { ready: true } }));
      }
    }
    vi.stubGlobal('Worker', FakeWorker);
    const files = makeBundle(2).files;
    const archive = await createZip(files);
    expect(Object.keys(fflate.unzipSync(new Uint8Array(await archive.arrayBuffer())))).toEqual(files.map((file) => file.name));
    expect(FakeWorker.instances[0].postMessage).toHaveBeenCalledOnce();
    expect(FakeWorker.instances[0].terminate).toHaveBeenCalledOnce();
    expect(mocks.zip).not.toHaveBeenCalled();
  });
  it('uses the callback ZIP API when a worker cannot be started', async () => {
    class UnavailableWorker { constructor() { throw new Error('blocked'); } }
    vi.stubGlobal('Worker', UnavailableWorker);
    const archive = await createZip(makeBundle(2).files);
    expect(Object.keys(fflate.unzipSync(new Uint8Array(await archive.arrayBuffer())))).toHaveLength(2);
    expect(mocks.zip).toHaveBeenCalledOnce();
  });
});

describe('batch export', () => {
  it.each([1, 10])('shares %i phone files synchronously before album upload without creating a ZIP', async (count) => {
    const zip = mocks.zip;
    const compress = vi.fn();
    const calls: string[] = []; let tick = false;
    const share = vi.fn(() => { expect(tick).toBe(false); calls.push('share'); return Promise.resolve(); });
    const canShare = device('iPhone', share);
    const upload = vi.fn(() => { calls.push('album'); return Promise.resolve('done'); });
    const bundle = makeBundle(count);
    void Promise.resolve().then(() => { tick = true; });
    const result = startBatchSave({ album: true, file: true }, bundle, upload, compress);
    expect(calls).toEqual(['share', 'album']);
    expect(canShare).toHaveBeenCalledWith({ files: bundle.files });
    expect(share).toHaveBeenCalledWith({ files: bundle.files });
    expect(await result.exportResult).toBe('shared');
    expect(await result.albumResult).toBe('done');
    expect(zip).not.toHaveBeenCalled(); expect(compress).not.toHaveBeenCalled();
  });
  it('creates ZIP only after completion for phones over ten and unsupported sharing', async () => {
    const zip = mocks.zip; const compress = vi.fn();
    const share = vi.fn(() => Promise.resolve());
    const canShare = device('Android', share);
    const tooMany = makeBundle(11);
    const result = exportBatch(tooMany, compress);
    expect(compress).toHaveBeenCalledOnce();
    expect(await result).toBe('downloaded');
    expect(canShare).not.toHaveBeenCalled();
    expect(mocks.downloadBlob).toHaveBeenCalledWith(expect.any(Blob), tooMany.zipName);
    device('Android', share, vi.fn(() => false));
    const unsupported = makeBundle(2);
    expect(await exportBatch(unsupported, compress)).toBe('downloaded');
    expect(mocks.downloadBlob).toHaveBeenCalledWith(expect.any(Blob), unsupported.zipName);
    expect(zip).toHaveBeenCalledTimes(2);
    expect(share).not.toHaveBeenCalled();
  });
  it.each(['Macintosh', 'iPhone'])('downloads one JPG on %s when sharing is unavailable', async (userAgent) => {
    const zip = mocks.zip;
    const share = vi.fn(() => Promise.resolve());
    device(userAgent, share, vi.fn(() => false));
    const one = makeBundle(1);
    expect(await exportBatch(one)).toBe('downloaded');
    expect(mocks.downloadBlob).toHaveBeenCalledWith(one.files[0], one.files[0].name);
    expect(share).not.toHaveBeenCalled(); expect(zip).not.toHaveBeenCalled();
  });
  it('downloads multiple desktop files as ZIP', async () => {
    device('Macintosh', vi.fn());
    const bundle = makeBundle(2);
    expect(await exportBatch(bundle)).toBe('downloaded');
    expect(mocks.downloadBlob).toHaveBeenCalledWith(expect.any(Blob), bundle.zipName);
  });
  it('falls back to one JPG after NotAllowedError while continuing the upload', async () => {
    const zip = mocks.zip;
    device('iPhone', vi.fn(() => Promise.reject(new DOMException('denied', 'NotAllowedError'))));
    const bundle = makeBundle(1); const upload = vi.fn(() => Promise.resolve());
    const result = startBatchSave({ album: true, file: true }, bundle, upload);
    expect(upload).toHaveBeenCalledOnce();
    expect(await result.exportResult).toBe('downloaded');
    expect(mocks.downloadBlob).toHaveBeenCalledWith(bundle.files[0], bundle.files[0].name);
    expect(zip).not.toHaveBeenCalled();
  });
  it('builds a ZIP only after a multi-file share is rejected', async () => {
    const zip = mocks.zip; const compress = vi.fn();
    let rejectShare!: (error: Error) => void;
    device('iPhone', vi.fn(() => new Promise((_resolve, reject) => { rejectShare = reject; })));
    const bundle = makeBundle(2);
    const result = exportBatch(bundle, compress);
    expect(zip).not.toHaveBeenCalled(); expect(compress).not.toHaveBeenCalled();
    rejectShare(new DOMException('denied', 'NotAllowedError'));
    expect(await result).toBe('downloaded');
    expect(compress).toHaveBeenCalledOnce(); expect(zip).toHaveBeenCalledOnce();
    expect(mocks.downloadBlob).toHaveBeenCalledWith(expect.any(Blob), bundle.zipName);
  });
  it('treats AbortError as cancellation and keeps uploading', async () => {
    const zip = mocks.zip;
    device('iPhone', vi.fn(() => Promise.reject(new DOMException('cancelled', 'AbortError'))));
    const upload = vi.fn(() => Promise.resolve());
    const result = startBatchSave({ album: true, file: true }, makeBundle(2), upload);
    expect(upload).toHaveBeenCalledOnce();
    expect(await result.exportResult).toBe('cancelled');
    expect(mocks.downloadBlob).not.toHaveBeenCalled(); expect(zip).not.toHaveBeenCalled();
  });
});
