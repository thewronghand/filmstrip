import { unzipSync } from 'fflate';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BatchStatusList, firstSaveError, hasPrepared, initialSaveRows, readyToSave, restoreCancelledExports, rowsToPreRender, runAlbumOnlyQueue, runFileQueue, shouldCloseEditorAfterSave, shouldCloseFilePopover, updateSaveRow, type PreparedSave, type SavePhoto, type SaveRow } from '@/components/SavePopover';
import { editorSnapshot } from '@/lib/album-gallery';
import { createExportBundle, startBatchSave, StreamingZip } from '@/lib/batch-export';
import type { BatchStatus } from '@/lib/batch';
import { canCompleteSave } from '@/lib/save-targets';
import { deriveSlots } from '@/lib/slots';

const row = (id: string): SaveRow => ({ photo: { id, name: `${id}.jpg`, original: new Blob(), albumId: null, newId: id }, render: 'waiting', upload: 'waiting', exported: false });
const preparePhoto = (photo: SavePhoto): PreparedSave => {
  const inputs = { date: '2026-11-23', cameraId: 'none', filmId: 'none', iso: '', aperture: '', shutter: '', photographer: '', overrides: {} };
  return {
    photo, width: 10, height: 10, inputs, snapshot: editorSnapshot(photo.original, inputs, deriveSlots(inputs)),
    images: { rendered: new Blob(['jpeg'], { type: 'image/jpeg' }), renderedWidth: 10, renderedHeight: 10, thumbnail: new Blob(['thumbnail']), thumbnailWidth: 2, thumbnailHeight: 2, placeholder: null },
  };
};
const preparedRow = (id: string): SaveRow => {
  const initial = row(id);
  return { ...initial, render: 'done', prepared: preparePhoto(initial.photo) };
};
afterEach(() => vi.unstubAllGlobals());

describe('batch save status', () => {
  it('shows the last render or upload failure and exposes the first failure for the editor banner', () => {
    const first = updateSaveRow(row('first'), 'render', 'failed', new Error('이미지를 읽을 수 없습니다.'));
    const second = updateSaveRow(row('second'), 'upload', 'failed', { status: 401 });
    const html = renderToStaticMarkup(<BatchStatusList rows={[first, second]} />);
    expect(html).toContain('이미지를 읽을 수 없습니다.');
    expect(html).toContain('로그인이 만료됐습니다. 다시 로그인해 주세요.');
    expect(firstSaveError([first, second])).toBe('이미지를 읽을 수 없습니다.');
    const retried = updateSaveRow(first, 'render', 'done');
    expect(firstSaveError([retried, second])).toBe('로그인이 만료됐습니다. 다시 로그인해 주세요.');
    expect(firstSaveError([retried, updateSaveRow(second, 'upload', 'done')])).toBeNull();
    expect(html.match(/aria-live=/g)).toHaveLength(1);
    expect(html.indexOf('</p>')).toBeLessThan(html.indexOf('<ol>'));
  });
  it('counts a streaming album photo only after both rendering and upload finish', () => {
    const pendingUpload = { ...row('a'), render: 'done', upload: 'waiting' } as SaveRow;
    const uploading = { ...pendingUpload, upload: 'working' } as SaveRow;
    const saved = { ...pendingUpload, upload: 'done' } as SaveRow;
    const renderCount = (value: SaveRow) => renderToStaticMarkup(<BatchStatusList rows={[value]} streaming album />);
    expect(renderCount(pendingUpload)).toContain('0/1');
    expect(renderCount(uploading)).toContain('0/1');
    expect(renderCount(saved)).toContain('1/1');
    expect(renderToStaticMarkup(<BatchStatusList rows={[pendingUpload]} streaming />)).toContain('1/1');
  });
  it('keeps the editor open when sharing is cancelled after the album upload', () => {
    const complete = { ...row('first'), render: 'done', upload: 'done', exported: true } as SaveRow;
    expect(shouldCloseEditorAfterSave({ album: true, file: true }, 'cancelled', [complete])).toBe(false);
    expect(shouldCloseEditorAfterSave({ album: true, file: true }, 'shared', [complete])).toBe(true);
    expect(shouldCloseEditorAfterSave({ album: true, file: false }, 'skipped', [complete])).toBe(true);
    expect(shouldCloseEditorAfterSave({ album: true, file: true }, 'failed', [complete])).toBe(false);
    expect(shouldCloseEditorAfterSave({ album: true, file: true }, 'shared', [{ ...complete, upload: 'failed' }])).toBe(false);
  });

  it('releases prepared images for album-only uploads, including failures', () => {
    const first = preparedRow('first');
    const second = preparedRow('second');
    const saved = updateSaveRow(first, 'upload', 'done', undefined, true);
    const failed = updateSaveRow(second, 'upload', 'failed', new Error('network'), true);
    expect(hasPrepared(saved)).toBe(false);
    expect(failed.prepared).toBeUndefined();
    expect(updateSaveRow(first, 'upload', 'done').prepared).toBe(first.prepared);
    expect(updateSaveRow(second, 'upload', 'failed', new Error('network')).prepared).toBe(second.prepared);
    const html = renderToStaticMarkup(<BatchStatusList rows={[saved, failed]} albumOnly />);
    expect(html).toContain('앨범 처리 2/2');
    expect(html).toContain('앨범 완료');
  });

  it('keeps a file-only cancellation open and shares the same rendered blob again', async () => {
    const share = vi.fn().mockRejectedValueOnce(new DOMException('cancelled', 'AbortError')).mockResolvedValueOnce(undefined);
    vi.stubGlobal('navigator', { userAgent: 'iPhone', platform: 'iPhone', maxTouchPoints: 0, canShare: () => true, share });
    const targets = { album: false, file: true };
    const initial = preparedRow('first');
    if (!hasPrepared(initial)) throw new Error('Missing test image');
    const originalPrepared = initial.prepared;
    const bundle = createExportBundle([{ name: initial.photo.name, blob: initial.prepared.images.rendered }]);
    const first = startBatchSave(targets, bundle, async () => {});
    expect(share).toHaveBeenCalledTimes(1);
    const result = await first.exportResult;
    const rows = restoreCancelledExports([{ ...initial, exported: true }], new Set([initial.photo.id]));
    expect(result).toBe('cancelled');
    expect(shouldCloseFilePopover(targets, result, rows)).toBe(false);
    expect(rows[0].exported).toBe(false);
    expect(rows[0].prepared).toBe(originalPrepared);
    if (!hasPrepared(rows[0])) throw new Error('Missing retained image');
    const retry = createExportBundle([{ name: rows[0].photo.name, blob: rows[0].prepared.images.rendered }]);
    const retried = startBatchSave(targets, retry, async () => {});
    expect(share).toHaveBeenCalledTimes(2);
    expect(await retry.files[0].text()).toBe(await bundle.files[0].text());
    expect(shouldCloseFilePopover(targets, await retried.exportResult, rows.map((item) => ({ ...item, exported: true })))).toBe(true);
  });
});

describe('album-only queue', () => {
  const targets = { album: true, file: false };
  function queueState(ids: string[]) {
    let rows = initialSaveRows(ids.map((id) => row(id).photo), targets);
    const getRow = (id: string) => rows.find((item) => item.photo.id === id);
    const status = (id: string, operation: 'render' | 'upload', next: BatchStatus, result?: PreparedSave, error?: unknown, release?: boolean) => {
      rows = rows.map((item) => item.photo.id === id ? { ...updateSaveRow(item, operation, next, error, release), ...(result ? { prepared: result } : {}) } : item);
    };
    return { getRows: () => rows, getRow, status };
  }

  it('opens without pre-rendering and allows immediate completion, then pre-renders when file export is enabled', () => {
    const photos = [row('a').photo, row('b').photo];
    const rows = initialSaveRows(photos, targets);
    const prepare = vi.fn();
    rowsToPreRender(rows, targets, false).forEach((item) => prepare(item.photo));
    expect(prepare).not.toHaveBeenCalled();
    expect(rows.map((item) => item.render)).toEqual(['waiting', 'waiting']);
    expect(canCompleteSave(targets, false, readyToSave(rows, targets, false))).toBe(true);
    expect(rowsToPreRender(rows, { ...targets, file: true }, true).map((item) => item.photo.id)).toEqual(['a', 'b']);
    const completed = { ...rows[0], render: 'done', upload: 'done', exported: true } as SaveRow;
    expect(rowsToPreRender([completed, rows[1]], { ...targets, file: true }, true).map((item) => item.photo.id)).toEqual(['b']);
  });

  it('prepares, uploads and releases one photo before preparing the next', async () => {
    const state = queueState(['a', 'b', 'c']);
    const calls: string[] = [];
    let held = 0; let maxHeld = 0;
    const prepare = vi.fn(async (photo: SavePhoto) => {
      calls.push(`p${photo.id}`); held++; maxHeld = Math.max(maxHeld, held);
      expect(state.getRows().filter(hasPrepared)).toHaveLength(0);
      return preparePhoto(photo);
    });
    const upload = vi.fn(async (prepared: PreparedSave) => {
      calls.push(`u${prepared.photo.id}`); expect(held).toBe(1);
      expect(state.getRows().filter(hasPrepared)).toHaveLength(0);
      held--;
    });
    await runAlbumOnlyQueue(['a', 'b', 'c'], state.getRow, prepare, upload, state.status);
    expect(calls).toEqual(['pa', 'ua', 'pb', 'ub', 'pc', 'uc']);
    expect(maxHeld).toBe(1); expect(held).toBe(0);
    expect(state.getRows().every((item) => item.render === 'done' && item.upload === 'done' && !item.prepared)).toBe(true);
    expect(shouldCloseEditorAfterSave(targets, 'skipped', state.getRows())).toBe(true);
    await runAlbumOnlyQueue(['a', 'b', 'c'], state.getRow, prepare, upload, state.status);
    expect(calls).toHaveLength(6);
  });

  it('continues after a render failure and retries only that photo', async () => {
    const state = queueState(['a', 'b', 'c']); const calls: string[] = [];
    let fail = true;
    const prepare = vi.fn(async (photo: SavePhoto) => {
      calls.push(`p${photo.id}`);
      if (photo.id === 'b' && fail) { fail = false; throw new Error('렌더 오류'); }
      return preparePhoto(photo);
    });
    const upload = vi.fn(async (prepared: PreparedSave) => { calls.push(`u${prepared.photo.id}`); });
    await runAlbumOnlyQueue(['a', 'b', 'c'], state.getRow, prepare, upload, state.status);
    expect(calls).toEqual(['pa', 'ua', 'pb', 'pc', 'uc']);
    expect(state.getRow('b')?.render).toBe('failed');
    expect(firstSaveError(state.getRows())).toBe('렌더 오류');
    expect(shouldCloseEditorAfterSave(targets, 'skipped', state.getRows())).toBe(false);
    await runAlbumOnlyQueue(state.getRows().filter((item) => item.render === 'failed').map((item) => item.photo.id), state.getRow, prepare, upload, state.status);
    expect(calls).toEqual(['pa', 'ua', 'pb', 'pc', 'uc', 'pb', 'ub']);
    expect(firstSaveError(state.getRows())).toBeNull();
    expect(shouldCloseEditorAfterSave(targets, 'skipped', state.getRows())).toBe(true);
  });

  it('continues after an upload failure, releases its result and retries only that photo', async () => {
    const state = queueState(['a', 'b', 'c']); const calls: string[] = [];
    let fail = true;
    const prepare = vi.fn(async (photo: SavePhoto) => { calls.push(`p${photo.id}`); return preparePhoto(photo); });
    const upload = vi.fn(async (prepared: PreparedSave) => {
      calls.push(`u${prepared.photo.id}`);
      if (prepared.photo.id === 'b' && fail) { fail = false; throw new Error('업로드 오류'); }
    });
    await runAlbumOnlyQueue(['a', 'b', 'c'], state.getRow, prepare, upload, state.status);
    expect(calls).toEqual(['pa', 'ua', 'pb', 'ub', 'pc', 'uc']);
    expect(state.getRow('b')?.upload).toBe('failed');
    expect(state.getRow('b')?.prepared).toBeUndefined();
    expect(firstSaveError(state.getRows())).toBe('업로드 오류');
    await runAlbumOnlyQueue(state.getRows().filter((item) => item.upload === 'failed').map((item) => item.photo.id), state.getRow, prepare, upload, state.status);
    expect(calls).toEqual(['pa', 'ua', 'pb', 'ub', 'pc', 'uc', 'pb', 'ub']);
    expect(firstSaveError(state.getRows())).toBeNull();
    expect(state.getRows().every((item) => item.upload === 'done' && !item.prepared)).toBe(true);
  });
});

describe('file download queue', () => {
  const targets = { album: true, file: true };
  function stateFor(ids: string[]) {
    let rows = initialSaveRows(ids.map((id) => row(id).photo), targets);
    const getRow = (id: string) => rows.find((item) => item.photo.id === id);
    const status = (id: string, operation: 'render' | 'upload', next: BatchStatus, result?: PreparedSave, error?: unknown, release?: boolean) => {
      rows = rows.map((item) => item.photo.id === id ? { ...updateSaveRow(item, operation, next, error, release), ...(result ? { prepared: result } : {}) } : item);
    };
    const markExported = (ids: string[]) => { rows = rows.map((item) => ids.includes(item.photo.id) ? { ...item, exported: true } : item); };
    return { getRows: () => rows, getRow, status, markExported };
  }
  it('opens without preparing and is immediately ready when share mode is off', () => {
    const rows = initialSaveRows([row('a').photo, row('b').photo], targets);
    const prepare = vi.fn();
    rowsToPreRender(rows, targets, false).forEach((item) => prepare(item.photo));
    expect(prepare).not.toHaveBeenCalled();
    expect(canCompleteSave(targets, false, readyToSave(rows, targets, false))).toBe(true);
    expect(rowsToPreRender(rows, targets, true)).toHaveLength(2);
    expect(readyToSave(rows, targets, true)).toBe(false);
  });
  it('adds and uploads each photo before preparing the next, without retaining row results', async () => {
    const state = stateFor(['a', 'b', 'c']);
    const calls: string[] = []; let held = 0; let maxHeld = 0;
    const prepare = vi.fn(async (photo: SavePhoto) => {
      calls.push(`p${photo.id}`); held++; maxHeld = Math.max(maxHeld, held);
      expect(state.getRows().filter(hasPrepared)).toHaveLength(0);
      return preparePhoto(photo);
    });
    const add = vi.fn(async (id: string) => { calls.push(`zip${id}`); expect(held).toBe(1); });
    const upload = vi.fn(async (prepared: PreparedSave) => { calls.push(`u${prepared.photo.id}`); expect(held).toBe(1); held--; });
    const added = await runFileQueue(['a', 'b', 'c'], state.getRow, prepare, upload, add, targets, state.status);
    expect(calls).toEqual(['pa', 'zipa', 'ua', 'pb', 'zipb', 'ub', 'pc', 'zipc', 'uc']);
    expect(added).toEqual(['a', 'b', 'c']); expect(maxHeld).toBe(1); expect(held).toBe(0);
    expect(state.getRows().every((item) => item.upload === 'done' && !item.prepared)).toBe(true);
  });
  it.each(['render', 'zip', 'upload'])('stops remaining work after becoming inactive during %s', async (stage) => {
    const state = stateFor(['a', 'b']);
    const calls: string[] = []; let active = true;
    const prepare = vi.fn(async (photo: SavePhoto) => { calls.push(`p${photo.id}`); if (stage === 'render') active = false; return preparePhoto(photo); });
    const add = vi.fn(async (id: string) => { calls.push(`zip${id}`); if (stage === 'zip') active = false; });
    const upload = vi.fn(async (prepared: PreparedSave) => { calls.push(`u${prepared.photo.id}`); if (stage === 'upload') active = false; });
    await runFileQueue(['a', 'b'], state.getRow, prepare, upload, add, targets, state.status, () => active);
    expect(calls).toEqual(stage === 'render' ? ['pa'] : stage === 'zip' ? ['pa', 'zipa'] : ['pa', 'zipa', 'ua']);
    expect(state.getRow('b')?.render).toBe('waiting');
  });
  it('continues after failure and retries only failed photos, leaving previously downloaded photos out', async () => {
    const state = stateFor(['a', 'b', 'c']); const calls: string[] = [];
    let fail = true;
    const prepare = vi.fn(async (photo: SavePhoto) => {
      calls.push(`p${photo.id}`);
      if (photo.id === 'b' && fail) { fail = false; throw new Error('렌더 오류'); }
      return preparePhoto(photo);
    });
    let zip = await StreamingZip.create();
    const add = vi.fn(async (id: string, prepared: PreparedSave) => { calls.push(`zip${id}`); await zip.add(`${id}.jpg`, prepared.images.rendered); });
    const upload = vi.fn(async (prepared: PreparedSave) => { calls.push(`u${prepared.photo.id}`); });
    const added = await runFileQueue(['a', 'b', 'c'], state.getRow, prepare, upload, add, targets, state.status);
    const firstArchive = unzipSync(new Uint8Array(await (await zip.finish()).arrayBuffer()));
    state.markExported(added);
    expect(added).toEqual(['a', 'c']); expect(Object.keys(firstArchive)).toEqual(['a.jpg', 'c.jpg']);
    expect(state.getRow('b')?.render).toBe('failed');
    const retry = state.getRows().filter((item) => item.render === 'failed').map((item) => item.photo.id);
    zip = await StreamingZip.create();
    expect(await runFileQueue(retry, state.getRow, prepare, upload, add, targets, state.status)).toEqual(['b']);
    const retryArchive = unzipSync(new Uint8Array(await (await zip.finish()).arrayBuffer()));
    expect(Object.keys(retryArchive)).toEqual(['b.jpg']);
    expect(calls).toEqual(['pa', 'zipa', 'ua', 'pb', 'pc', 'zipc', 'uc', 'pb', 'zipb', 'ub']);
  });
  it('retries a failed upload without adding the downloaded photo to another ZIP', async () => {
    const state = stateFor(['a', 'b']); let fail = true;
    const add = vi.fn(async () => {});
    const prepare = vi.fn(async (photo: SavePhoto) => preparePhoto(photo));
    const upload = vi.fn(async (prepared: PreparedSave) => { if (prepared.photo.id === 'b' && fail) { fail = false; throw new Error('업로드 오류'); } });
    const added = await runFileQueue(['a', 'b'], state.getRow, prepare, upload, add, targets, state.status);
    state.markExported(added);
    expect(state.getRow('b')?.upload).toBe('failed');
    expect(await runFileQueue(['b'], state.getRow, prepare, upload, add, targets, state.status)).toEqual([]);
    expect(add).toHaveBeenCalledTimes(2); expect(state.getRow('b')?.upload).toBe('done');
    expect(state.getRows().filter(hasPrepared)).toHaveLength(0);
  });
});
