import { unzipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ downloadBlob: vi.fn() }));
vi.mock('@/lib/download', () => ({ downloadBlob: mocks.downloadBlob }));
import { createExportBundle, createFileOutput, exportBatch, shouldPreRenderForShare, startBatchSave, StreamingZip, uniqueExportNames, zipFilename, type ExportBundle } from '@/lib/batch-export';
import { startZipWorker, type ZipRequest, type ZipResponse } from '@/lib/zip.worker';

const makeBundle = (count: number): ExportBundle => ({
  files: Array.from({ length: count }, (_, index) => new File([`${index}`], `photo-${index}.jpg`, { type: 'image/jpeg' })),
  zipName: 'filmstrip-test.zip',
});
const device = (userAgent: string, share?: ReturnType<typeof vi.fn>, canShare?: ReturnType<typeof vi.fn>) => {
  vi.stubGlobal('navigator', { userAgent, platform: 'test', maxTouchPoints: 0, share, canShare });
};
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks(); });

class FakeWorker {
  static instances: FakeWorker[] = [];
  static failOnAdd = 0;
  static failOnEnd = false;
  static hangOnAdd = 0;
  static hangOnEnd = false;
  onmessage: ((event: { data: ZipResponse }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  terminate = vi.fn();
  private listener: ((event: MessageEvent<ZipRequest>) => void) | null = null;
  private adds = 0;
  private failing = false;
  private hanging = false;
  postMessage = vi.fn((message: ZipRequest, transfers: Transferable[] = []) => {
    const cloned = structuredClone(message, { transfer: transfers });
    if (message.type === 'add') this.adds++;
    this.hanging = message.type === 'add' && this.adds === FakeWorker.hangOnAdd || message.type === 'end' && FakeWorker.hangOnEnd;
    if (message.type === 'end' && FakeWorker.failOnEnd) { queueMicrotask(() => this.onerror?.()); return; }
    this.listener?.({ data: cloned } as MessageEvent<ZipRequest>);
  });
  constructor() {
    FakeWorker.instances.push(this);
    startZipWorker({
      addEventListener: (_type, listener) => { this.listener = listener; },
      postMessage: (message, transfers = []) => {
        if (this.hanging && (message.type === 'added' || message.type === 'done')) return;
        if (this.adds === FakeWorker.failOnAdd && this.adds > 0 && message.type === 'chunk') {
          const cloned = structuredClone(message, { transfer: transfers });
          if (!this.failing) {
            this.failing = true;
            queueMicrotask(() => this.onmessage?.({ data: cloned }));
            queueMicrotask(() => this.onerror?.());
          } else queueMicrotask(() => this.onmessage?.({ data: cloned }));
          return;
        }
        if (this.failing) return;
        const cloned = structuredClone(message, { transfer: transfers });
        queueMicrotask(() => this.onmessage?.({ data: cloned }));
      },
    });
  }
}

async function assertArchive(blob: Blob) {
  expect(blob.type).toBe('application/zip');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  expect(bytes[8]).toBe(0); expect(bytes[9]).toBe(0);
  const entries = unzipSync(bytes);
  expect(Object.keys(entries)).toEqual(['사진-filmstrip.jpg', 'two.jpg']);
  expect(Array.from(entries['사진-filmstrip.jpg'])).toEqual([0, 1, 2, 255]);
  expect(new TextDecoder().decode(entries['two.jpg'])).toBe('second');
}
async function makeArchive() {
  const zip = await StreamingZip.create();
  await zip.add('사진-filmstrip.jpg', new Blob([new Uint8Array([0, 1, 2, 255])]));
  await zip.add('two.jpg', new Blob(['second']));
  return zip.finish();
}

describe('streaming ZIP creation', () => {
  it('deduplicates names and preserves the timestamp format', () => {
    expect(uniqueExportNames(['a.jpg', 'a.png', 'A.JPG', 'a-2.jpg', 'a.jpg', '/.png'])).toEqual([
      'a-filmstrip.jpg', 'a-filmstrip-2.jpg', 'A-filmstrip-3.jpg', 'a-2-filmstrip.jpg', 'a-filmstrip-4.jpg', '_-filmstrip.jpg',
    ]);
    expect(zipFilename(new Date(2026, 10, 23, 7, 5))).toBe('filmstrip-20261123-0705.zip');
  });
  it('streams transferred inputs and output chunks through the worker', async () => {
    FakeWorker.instances = []; FakeWorker.failOnAdd = 0; FakeWorker.failOnEnd = false; FakeWorker.hangOnAdd = 0; FakeWorker.hangOnEnd = false;
    vi.stubGlobal('Worker', FakeWorker);
    await assertArchive(await makeArchive());
    const worker = FakeWorker.instances[0];
    expect(worker.postMessage).toHaveBeenCalledTimes(3);
    for (const [message, transfers] of worker.postMessage.mock.calls.slice(0, 2)) {
      expect(message.type).toBe('add');
      if (message.type === 'add') expect(transfers).toEqual([message.data]);
    }
    expect(worker.terminate).toHaveBeenCalledOnce();
  });
  it.each(['startup', 'add', 'end'])('falls back to the main thread after a worker %s failure', async (failure) => {
    FakeWorker.instances = []; FakeWorker.failOnAdd = failure === 'add' ? 2 : 0; FakeWorker.failOnEnd = failure === 'end'; FakeWorker.hangOnAdd = 0; FakeWorker.hangOnEnd = false;
    if (failure === 'startup') vi.stubGlobal('Worker', class { constructor() { throw new Error('blocked'); } });
    else vi.stubGlobal('Worker', FakeWorker);
    await assertArchive(await makeArchive());
    if (failure !== 'startup') expect(FakeWorker.instances[0].terminate).toHaveBeenCalledOnce();
  });
  it.each(['add', 'end'])('terminates and rebuilds existing entries when the worker hangs during %s', async (phase) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    FakeWorker.instances = []; FakeWorker.failOnAdd = 0; FakeWorker.failOnEnd = false;
    FakeWorker.hangOnAdd = phase === 'add' ? 2 : 0; FakeWorker.hangOnEnd = phase === 'end';
    vi.stubGlobal('Worker', FakeWorker);
    const zip = await StreamingZip.create();
    await zip.add('사진-filmstrip.jpg', new Blob([new Uint8Array([0, 1, 2, 255])]));
    if (phase === 'end') await zip.add('two.jpg', new Blob(['second']));
    const pending = phase === 'add' ? zip.add('two.jpg', new Blob(['second'])) : zip.finish();
    for (let i = 0; i < 10 && FakeWorker.instances[0].postMessage.mock.calls.length < (phase === 'add' ? 2 : 3); i++) await Promise.resolve();
    expect(FakeWorker.instances[0].postMessage).toHaveBeenCalledTimes(phase === 'add' ? 2 : 3);
    await vi.advanceTimersByTimeAsync(30_000);
    const result = await pending;
    const archive = phase === 'add' ? await zip.finish() : result as Blob;
    await assertArchive(archive);
    expect(FakeWorker.instances[0].terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('rebuilds entries if a worker fails between requests', async () => {
    FakeWorker.instances = []; FakeWorker.failOnAdd = 0; FakeWorker.failOnEnd = false; FakeWorker.hangOnAdd = 0; FakeWorker.hangOnEnd = false;
    vi.stubGlobal('Worker', FakeWorker);
    const zip = await StreamingZip.create();
    await zip.add('사진-filmstrip.jpg', new Blob([new Uint8Array([0, 1, 2, 255])]));
    FakeWorker.instances[0].onerror?.();
    await zip.add('two.jpg', new Blob(['second']));
    await assertArchive(await zip.finish());
    expect(FakeWorker.instances[0].terminate).toHaveBeenCalledOnce();
  });
  it('does not download when the save becomes inactive during ZIP finalization', async () => {
    let active = true;
    const output = await createFileOutput(2, () => active);
    await output.add('one.jpg', new Blob(['one']));
    const finish = output.finish();
    active = false;
    await finish; output.dispose();
    expect(mocks.downloadBlob).not.toHaveBeenCalled();
  });
  it('does not download an archive when no photos were added', async () => {
    const output = await createFileOutput(3);
    await output.finish(); output.dispose();
    expect(mocks.downloadBlob).not.toHaveBeenCalled();
  });
  it('downloads a single photo as JPEG and a one-photo retry from a batch as ZIP', async () => {
    const jpeg = new Blob(['jpeg'], { type: 'image/jpeg' });
    const single = await createFileOutput(1);
    await single.add('one.jpg', jpeg); await single.finish(); single.dispose();
    expect(mocks.downloadBlob).toHaveBeenCalledWith(jpeg, 'one.jpg');
    const retry = await createFileOutput(3);
    await retry.add('사진.jpg', jpeg); await retry.finish(); retry.dispose();
    const [archive, name] = mocks.downloadBlob.mock.calls[1] as [Blob, string];
    expect(name).toMatch(/\.zip$/);
    const contents = unzipSync(new Uint8Array(await archive.arrayBuffer()));
    expect(Object.keys(contents)).toEqual(['사진.jpg']);
    expect(new TextDecoder().decode(contents['사진.jpg'])).toBe('jpeg');
  });
  it('terminates a worker that fails the five second startup deadline', async () => {
    vi.useFakeTimers();
    class SilentWorker { static last: SilentWorker; terminate = vi.fn(); constructor() { SilentWorker.last = this; } }
    vi.stubGlobal('Worker', SilentWorker);
    const opening = StreamingZip.create();
    await vi.advanceTimersByTimeAsync(5000);
    const zip = await opening;
    expect(SilentWorker.last.terminate).toHaveBeenCalledOnce();
    await zip.add('test.jpg', new Blob(['x']));
    expect(Object.keys(unzipSync(new Uint8Array(await (await zip.finish()).arrayBuffer())))).toEqual(['test.jpg']);
    vi.useRealTimers();
  });
});

describe('batch export', () => {
  it('pre-renders for sharing only on iOS with both share functions', () => {
    const share = vi.fn(() => Promise.resolve()); const canShare = vi.fn(() => true);
    device('iPhone', share, canShare);
    expect(shouldPreRenderForShare()).toBe(true);
    expect(canShare).not.toHaveBeenCalled();
    device('iPhone', undefined, canShare); expect(shouldPreRenderForShare()).toBe(false);
    device('iPhone', share, undefined); expect(shouldPreRenderForShare()).toBe(false);
    device('Macintosh', share, canShare); expect(shouldPreRenderForShare()).toBe(false);
    // Android는 공유 시트에 저장 항목이 없어 '파일로 내보내기'를 다운로드로 한다
    device('Linux; Android 14', share, canShare); expect(shouldPreRenderForShare()).toBe(false);
  });
  it.each(['android', 'ios'] as const)('never builds a ZIP on %s and spaces the JPEG downloads', async (platform) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const create = vi.spyOn(StreamingZip, 'create');
    const output = await createFileOutput(3, () => true, platform);
    const blobs = [0, 1, 2].map((index) => new Blob([`${index}`], { type: 'image/jpeg' }));
    await output.add('a.jpg', blobs[0]);
    expect(mocks.downloadBlob).toHaveBeenCalledTimes(1);
    const second = output.add('b.jpg', blobs[1]);
    await vi.advanceTimersByTimeAsync(399);
    expect(mocks.downloadBlob).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1); await second;
    expect(mocks.downloadBlob).toHaveBeenCalledTimes(2);
    const third = output.add('c.jpg', blobs[2]);
    await vi.advanceTimersByTimeAsync(400); await third;
    await output.finish(); output.dispose();
    expect(create).not.toHaveBeenCalled();
    expect(mocks.downloadBlob.mock.calls).toEqual([[blobs[0], 'a.jpg'], [blobs[1], 'b.jpg'], [blobs[2], 'c.jpg']]);
  });
  it('keeps the desktop ZIP for several photos', async () => {
    const create = vi.spyOn(StreamingZip, 'create');
    const output = await createFileOutput(2, () => true, 'desktop');
    await output.add('a.jpg', new Blob(['a'])); await output.add('b.jpg', new Blob(['b']));
    await output.finish(); output.dispose();
    expect(create).toHaveBeenCalledOnce();
    expect(mocks.downloadBlob).toHaveBeenCalledOnce();
    expect(mocks.downloadBlob.mock.calls[0][1]).toMatch(/\.zip$/);
  });
  it.each([1, 10])('shares %i phone files synchronously before album upload', async (count) => {
    const calls: string[] = []; let tick = false;
    const share = vi.fn(() => { expect(tick).toBe(false); calls.push('share'); return Promise.resolve(); });
    const canShare = vi.fn(() => true); device('iPhone', share, canShare);
    const upload = vi.fn(() => { calls.push('album'); return Promise.resolve('done'); });
    const bundle = makeBundle(count);
    void Promise.resolve().then(() => { tick = true; });
    const result = startBatchSave({ album: true, file: true }, bundle, upload);
    expect(calls).toEqual(['share', 'album']);
    expect(canShare).toHaveBeenCalledWith({ files: bundle.files });
    expect(share).toHaveBeenCalledWith({ files: bundle.files });
    expect(await result.exportResult).toBe('shared'); expect(await result.albumResult).toBe('done');
  });
  it('downloads one JPG when sharing is unavailable', async () => {
    const share = vi.fn(() => Promise.resolve()); device('iPhone', share, vi.fn(() => false));
    const one = makeBundle(1);
    expect(await exportBatch(one)).toBe('downloaded');
    expect(mocks.downloadBlob).toHaveBeenCalledWith(one.files[0], one.files[0].name);
    expect(share).not.toHaveBeenCalled();
  });
  it('downloads each JPEG instead of a ZIP on a phone when canShare rejects the files or a share fails', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const create = vi.spyOn(StreamingZip, 'create');
    const share = vi.fn(() => Promise.reject(new DOMException('denied', 'NotAllowedError')));
    device('iPhone', share, vi.fn(() => false));
    const bundle = createExportBundle([{ name: 'one.jpg', blob: new Blob(['first']) }, { name: 'two.jpg', blob: new Blob(['second']) }]);
    const first = exportBatch(bundle);
    await vi.runAllTimersAsync();
    expect(await first).toBe('downloaded');
    expect(share).not.toHaveBeenCalled();
    device('iPhone', share, vi.fn(() => true));
    const second = exportBatch(bundle);
    await vi.runAllTimersAsync();
    expect(await second).toBe('downloaded');
    expect(share).toHaveBeenCalledOnce();
    expect(create).not.toHaveBeenCalled();
    expect(mocks.downloadBlob.mock.calls.map((call) => call[1])).toEqual(['one-filmstrip.jpg', 'two-filmstrip.jpg', 'one-filmstrip.jpg', 'two-filmstrip.jpg']);
  });
  it('stops the remaining phone fallback downloads when the save becomes inactive', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    device('iPhone', vi.fn(() => Promise.reject(new DOMException('denied', 'NotAllowedError'))), vi.fn(() => true));
    let active = true;
    const result = exportBatch(makeBundle(3), undefined, 'ios', () => active);
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.downloadBlob).toHaveBeenCalledTimes(1);
    active = false;
    await vi.runAllTimersAsync();
    expect(await result).toBe('downloaded');
    expect(mocks.downloadBlob).toHaveBeenCalledTimes(1);
  });
  it('builds a ZIP on desktop when the share fallback downloads several photos', async () => {
    const create = vi.spyOn(StreamingZip, 'create');
    device('Windows', vi.fn(), vi.fn(() => true));
    expect(await exportBatch(makeBundle(2))).toBe('downloaded');
    expect(create).toHaveBeenCalledOnce();
    expect(mocks.downloadBlob.mock.calls[0][1]).toBe('filmstrip-test.zip');
  });
  it('treats AbortError as cancellation and continues the album upload', async () => {
    device('iPhone', vi.fn(() => Promise.reject(new DOMException('cancelled', 'AbortError'))), vi.fn(() => true));
    const upload = vi.fn(() => Promise.resolve());
    const result = startBatchSave({ album: true, file: true }, makeBundle(2), upload);
    expect(upload).toHaveBeenCalledOnce(); expect(await result.exportResult).toBe('cancelled');
    expect(mocks.downloadBlob).not.toHaveBeenCalled();
  });
});
