import { unzipSync } from 'fflate';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { androidShareLabel, BatchStatusList, completeButtonLabel, effectivePublic, nextAndroidShareIds, releaseSharedPrepared, firstSaveError, forgetSavedPublic, openingPublicChoice, openSaveRows, publicCheckboxDisabled, recordSavedPublic, rowsForPublicChange, runAlbumSaveQueue, runPublicOnlyUpdates, hasPrepared, initialSaveRows, readyToSave, restoreCancelledExports, rowsToPreRender, runAlbumOnlyQueue, runFileQueue, shouldCloseEditorAfterSave, shouldCloseFilePopover, updateSaveRow, type PreparedSave, type SavePhoto, type SaveRow } from '@/components/SavePopover';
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

describe('public checkbox', () => {
  const saved = (id: string, albumPublic = true): SavePhoto => ({ id, name: `${id}.jpg`, original: new Blob(), albumId: `album-${id}`, newId: id, albumSaved: true, albumPublic });

  // SavePopover의 업로드·공개 갱신 래퍼와 같게: 시작 시점의 체크값으로 저장하고 끝나면 savedId·savedPublic을 기록한다
  function popover(initial: SaveRow[], failUploads: string[] = [], initialChecked = true) {
    let rows = initial;
    let checked = initialChecked;
    const fail = new Set(failUploads);
    const calls = { prepare: 0, upload: [] as [string, boolean][], updatePublic: [] as [string, boolean][] };
    const getRow = (id: string) => rows.find((item) => item.photo.id === id);
    const status = (id: string, operation: 'render' | 'upload', next: BatchStatus, result?: PreparedSave, error?: unknown, release?: boolean) => {
      rows = rows.map((item) => item.photo.id === id ? { ...updateSaveRow(item, operation, next, error, release), ...(result ? { prepared: result } : {}) } : item);
    };
    const prepare = async (photo: SavePhoto) => { calls.prepare += 1; return preparePhoto(photo); };
    const upload = async (prepared: PreparedSave) => {
      const value = checked;
      if (fail.delete(prepared.photo.id)) throw new Error('업로드 오류');
      calls.upload.push([prepared.photo.id, value]);
      rows = recordSavedPublic(rows, prepared.photo.id, `album-${prepared.photo.id}`, value);
    };
    const updatePublic = async (row: SaveRow & { savedId: string }) => {
      const value = checked;
      calls.updatePublic.push([row.savedId, value]);
      rows = recordSavedPublic(rows, row.photo.id, row.savedId, value);
    };
    const setPublic = (value: boolean) => { checked = value; rows = rowsForPublicChange(rows, value); };
    const replaceRows = (next: SaveRow[]) => { rows = next; };
    const retryIds = () => rows.filter((item) => item.upload !== 'done' && (item.render === 'failed' || item.upload === 'failed' || item.publicOnly)).map((item) => item.photo.id);
    return { calls, getRow, status, prepare, upload, updatePublic, setPublic, replaceRows, retryIds, rows: () => rows, checked: () => checked };
  }

  it('is disabled while the album target is off or the popover is busy', () => {
    expect(publicCheckboxDisabled({ album: true, file: false }, false)).toBe(false);
    expect(publicCheckboxDisabled({ album: false, file: true }, false)).toBe(true);
    expect(publicCheckboxDisabled({ album: true, file: true }, true)).toBe(true);
  });

  it('starts from the value actually saved in the album, independent of the checkbox or remembered choice', () => {
    // 저장된 값은 편집기 사진 상태(albumPublic)에서 온다
    const rows = initialSaveRows([saved('a', true), saved('b', false), row('c').photo], { album: true, file: false });
    expect(rows.map((item) => [item.savedId, item.savedPublic])).toEqual([['album-a', true], ['album-b', false], [undefined, undefined]]);
    expect(openingPublicChoice([saved('a', false), saved('b', false)], () => true)).toBe(false);
    expect(openingPublicChoice([saved('a', true), saved('b', false)], () => false)).toBe(false);
    expect(openingPublicChoice([saved('a', true), row('c').photo], () => false)).toBe(false);
    expect(openingPublicChoice([saved('a', true)], () => false)).toBe(true);
  });

  it('after closing and reopening, still updates photos whose saved value differs from the checkbox', async () => {
    // 새 3장 공개 저장(앨범+파일) → 공유 취소 → 닫기 → 다시 열기: 기억값이 비공개여도 저장된 값(공개)과 비교한다
    const targets = { album: true, file: true };
    const photos = ['a', 'b', 'c'].map((id) => saved(id, true));
    const remembered = false;
    const state = popover(openSaveRows(photos, targets, remembered), [], remembered);
    expect(state.rows().map((item) => [item.upload, Boolean(item.publicOnly)])).toEqual([['waiting', true], ['waiting', true], ['waiting', true]]);
    expect(shouldCloseEditorAfterSave(targets, 'shared', state.rows().map((item) => ({ ...item, render: 'done', exported: true })), false)).toBe(false);
    await runPublicOnlyUpdates(['a', 'b', 'c'], state.getRow, state.updatePublic, state.status);
    expect(state.calls.updatePublic).toEqual([['album-a', false], ['album-b', false], ['album-c', false]]);
    expect(shouldCloseEditorAfterSave(targets, 'shared', state.rows().map((item) => ({ ...item, render: 'done', exported: true })), false)).toBe(true);
  });

  it('after reopening private photos, turning public on updates them (opposite direction)', async () => {
    const targets = { album: true, file: false };
    const photos = ['a', 'b'].map((id) => saved(id, false));
    const opening = openingPublicChoice(photos, () => true);
    expect(opening).toBe(false);
    const state = popover(openSaveRows(photos, targets, opening));
    expect(state.rows().map((item) => item.upload)).toEqual(['done', 'done']);
    state.setPublic(true);
    await runAlbumSaveQueue(state.retryIds(), state.getRow, state.prepare, state.upload, state.updatePublic, state.status);
    expect(state.calls).toEqual({ prepare: 0, upload: [], updatePublic: [['album-a', true], ['album-b', true]] });
    expect(shouldCloseEditorAfterSave(targets, 'skipped', state.rows(), true)).toBe(true);
  });

  it('marks saved photos public-only when the checkbox differs and back when it matches', () => {
    const rows = initialSaveRows([saved('a'), row('b').photo], { album: true, file: false });
    expect(rows.map((item) => [item.upload, item.savedId, item.savedPublic])).toEqual([['done', 'album-a', true], ['waiting', undefined, undefined]]);
    const changed = rowsForPublicChange(rows, false);
    expect(changed.map((item) => [item.upload, Boolean(item.publicOnly)])).toEqual([['waiting', true], ['waiting', false]]);
    const reverted = rowsForPublicChange(changed, true);
    expect(reverted.map((item) => [item.upload, Boolean(item.publicOnly)])).toEqual([['done', false], ['waiting', false]]);
    expect(rowsForPublicChange([{ ...changed[0], upload: 'failed' }], true)[0].upload).toBe('done');
  });

  it('updates only is_public for a public-only change without rendering or uploading, then allows closing', async () => {
    const targets = { album: true, file: false };
    const state = popover(initialSaveRows([saved('a'), row('b').photo], targets));
    state.setPublic(false);
    await runAlbumSaveQueue(['a'], state.getRow, state.prepare, state.upload, state.updatePublic, state.status);
    expect(state.calls).toEqual({ prepare: 0, upload: [], updatePublic: [['album-a', false]] });
    expect(state.getRow('a')).toMatchObject({ upload: 'done', savedPublic: false });
    await runAlbumSaveQueue(['b'], state.getRow, state.prepare, state.upload, state.updatePublic, state.status);
    expect(state.calls).toEqual({ prepare: 1, upload: [['b', false]], updatePublic: [['album-a', false]] });
    expect(shouldCloseEditorAfterSave(targets, 'skipped', state.rows(), false)).toBe(true);
  });

  it('applies a later public change to photos uploaded earlier in the same popover', async () => {
    // 3장 공개 저장 중 1장 실패 → '공개' 끄고 재시도 → 성공했던 2장도 비공개로 갱신
    const targets = { album: true, file: false };
    const state = popover(initialSaveRows(['a', 'b', 'c'].map((id) => row(id).photo), targets), ['b']);
    await runAlbumSaveQueue(['a', 'b', 'c'], state.getRow, state.prepare, state.upload, state.updatePublic, state.status);
    expect(state.rows().map((item) => [item.upload, item.savedPublic])).toEqual([['done', true], ['failed', undefined], ['done', true]]);
    state.setPublic(false);
    expect(shouldCloseEditorAfterSave(targets, 'skipped', state.rows(), false)).toBe(false);
    expect(state.retryIds()).toEqual(['a', 'b', 'c']);
    await runAlbumSaveQueue(state.retryIds(), state.getRow, state.prepare, state.upload, state.updatePublic, state.status);
    expect(state.calls.upload).toEqual([['a', true], ['c', true], ['b', false]]);
    expect(state.calls.updatePublic).toEqual([['album-a', false], ['album-c', false]]);
    expect(state.rows().map((item) => item.savedPublic)).toEqual([false, false, false]);
    expect(shouldCloseEditorAfterSave(targets, 'skipped', state.rows(), false)).toBe(true);
  });

  it('switches album-saved rows to a public-only update after a cancelled share', async () => {
    const targets = { album: true, file: true };
    const state = popover(['a', 'b'].map((id) => preparedRow(id)));
    for (const id of ['a', 'b']) { await state.upload(state.getRow(id)!.prepared!); state.status(id, 'upload', 'done'); }
    // 공유 취소: 내보내기는 안 됐고 앨범 저장은 공개로 끝남
    expect(shouldCloseEditorAfterSave(targets, 'cancelled', state.rows(), true)).toBe(false);
    state.setPublic(false);
    expect(state.rows().map((item) => [item.upload, Boolean(item.publicOnly), Boolean(item.prepared)])).toEqual([['waiting', true, true], ['waiting', true, true]]);
    await runPublicOnlyUpdates(['a', 'b'], state.getRow, state.updatePublic, state.status);
    const exported = state.rows().map((item) => ({ ...item, exported: true }));
    expect(state.calls.upload).toHaveLength(2);
    expect(state.calls.updatePublic).toEqual([['album-a', false], ['album-b', false]]);
    expect(shouldCloseEditorAfterSave(targets, 'shared', exported, false)).toBe(true);
  });

  it('shows a failed public-only update and retries it without a full save', async () => {
    const state = popover(initialSaveRows([saved('a')], { album: true, file: false }));
    state.setPublic(false);
    const failing = vi.fn().mockRejectedValueOnce(new Error('공개 설정을 바꾸지 못했습니다.'));
    await runAlbumSaveQueue(['a'], state.getRow, state.prepare, state.upload, failing, state.status);
    expect(state.getRow('a')).toMatchObject({ upload: 'failed', uploadError: '공개 설정을 바꾸지 못했습니다.' });
    expect(state.retryIds()).toEqual(['a']);
    await runAlbumSaveQueue(state.retryIds(), state.getRow, state.prepare, state.upload, state.updatePublic, state.status);
    expect(state.getRow('a')).toMatchObject({ upload: 'done', savedPublic: false });
    expect(state.calls.prepare).toBe(0);
  });

  it('skips the full upload of a public-only row in the file queue', async () => {
    const targets = { album: true, file: true };
    const state = popover(initialSaveRows([saved('a')], targets));
    state.setPublic(false);
    const addFile = vi.fn(async () => {});
    await runFileQueue(['a'], state.getRow, state.prepare, state.upload, addFile, targets, state.status);
    expect(addFile).toHaveBeenCalledTimes(1);
    expect(state.calls.upload).toEqual([]);
    expect(state.getRow('a')?.upload).toBe('waiting');
  });

  it('closes only when every saved public value matches the checked value', () => {
    const targets = { album: true, file: false };
    const done = { ...row('a'), render: 'done', upload: 'done', savedId: 'album-a', savedPublic: true } as SaveRow;
    expect(shouldCloseEditorAfterSave(targets, 'skipped', [done], true)).toBe(true);
    expect(shouldCloseEditorAfterSave(targets, 'skipped', [done], false)).toBe(false);
    expect(shouldCloseEditorAfterSave(targets, 'skipped', [{ ...done, savedPublic: undefined }], true)).toBe(false);
  });

  it('treats a failed public-only update as unknown so reverting the checkbox still writes', async () => {
    // 체크 해제 → 갱신 실패(늦은 커밋 가능) → 체크를 원래대로 되돌려도 쓰기 없이 완료되면 안 된다
    const targets = { album: true, file: false };
    const state = popover(initialSaveRows([saved('a', true)], targets));
    state.setPublic(false);
    // SavePopover의 updatePublic 래퍼와 같게: 실패하면 forgetSavedPublic 후 다시 던진다
    const failing = async (item: SaveRow & { savedId: string }) => { state.replaceRows(forgetSavedPublic(state.rows(), item.photo.id)); throw new Error('공개 설정을 바꾸지 못했습니다.'); };
    await runPublicOnlyUpdates(['a'], state.getRow, failing, state.status);
    expect(state.getRow('a')).toMatchObject({ upload: 'failed', publicOnly: true, savedPublic: undefined });
    state.setPublic(true);
    expect(state.getRow('a')).toMatchObject({ upload: 'failed', publicOnly: true });
    expect(shouldCloseEditorAfterSave(targets, 'skipped', state.rows().map((item) => ({ ...item, upload: 'done' as const })), true)).toBe(false);
    await runAlbumSaveQueue(state.retryIds(), state.getRow, state.prepare, state.upload, state.updatePublic, state.status);
    expect(state.calls.updatePublic).toEqual([['album-a', true]]);
    expect(state.getRow('a')).toMatchObject({ upload: 'done', savedPublic: true });
    expect(shouldCloseEditorAfterSave(targets, 'skipped', state.rows(), true)).toBe(true);
  });

  it('reopens a photo with an unknown saved value as a public-only update for either checkbox value', () => {
    const photo: SavePhoto = { ...saved('a'), albumPublic: undefined };
    for (const checked of [true, false]) {
      const rows = openSaveRows([photo], { album: true, file: false }, checked);
      expect(rows[0]).toMatchObject({ upload: 'waiting', publicOnly: true, savedId: 'album-a', savedPublic: undefined });
    }
  });

  it('treats every save as public when the is_public column is missing', () => {
    expect(effectivePublic(false, false)).toBe(true);
    expect(effectivePublic(true, false)).toBe(false);
    expect(effectivePublic(true, true)).toBe(true);
  });
});

describe('phone share chunks', () => {
  const targets = { album: false, file: true };
  const ids = Array.from({ length: 25 }, (_, i) => `p${i}`);
  it('pre-renders iOS shares ten at a time and moves to the next chunk after a share', () => {
    let rows = ids.map(row);
    const first = rowsToPreRender(rows, targets, true);
    expect(first.map((item) => item.photo.id)).toEqual(ids.slice(0, 10));
    rows = rows.map((item) => first.includes(item) ? preparedRow(item.photo.id) : item);
    expect(rowsToPreRender(rows, targets, true)).toEqual([]);
    expect(completeButtonLabel(rows, targets, true)).toBe('완료');
    // 공유 후: 공유한 장은 내보냄 표시, 앨범 업로드가 없는 장은 준비 이미지를 놓는다
    const shared = new Set(ids.slice(0, 10));
    rows = releaseSharedPrepared(rows.map((item) => shared.has(item.photo.id) ? { ...item, exported: true } : item), shared, new Set());
    expect(rows.filter(hasPrepared)).toHaveLength(0);
    expect(rowsToPreRender(rows, targets, true).map((item) => item.photo.id)).toEqual(ids.slice(10, 20));
    expect(completeButtonLabel(rows, targets, true)).toBe('다음 10장 공유');
    rows = rows.map((item, index) => index < 20 ? { ...item, exported: true } : item);
    expect(rowsToPreRender(rows, targets, true).map((item) => item.photo.id)).toEqual(ids.slice(20));
    expect(completeButtonLabel(rows, targets, true)).toBe('다음 5장 공유');
    expect(completeButtonLabel(rows, targets, false)).toBe('완료');
    // 렌더에 실패한 장은 남은 장에서 뺀다
    const withFailures = rows.map((item, index) => index >= 22 ? { ...item, render: 'failed' as const, renderError: '실패' } : item);
    expect(completeButtonLabel(withFailures, targets, true)).toBe('다음 2장 공유');
    expect(completeButtonLabel(withFailures.map((item, index) => index < 22 ? { ...item, exported: true } : item), targets, true)).toBe('완료');
  });
  it('keeps prepared images that the album upload still needs', () => {
    const rows = [preparedRow('a'), preparedRow('b')].map((item) => ({ ...item, exported: true }));
    const released = releaseSharedPrepared(rows, new Set(['a', 'b']), new Set(['a']));
    expect(hasPrepared(released[0])).toBe(true);
    expect(hasPrepared(released[1])).toBe(false);
  });
  it('does not re-render exported public-only rows', () => {
    const exported = { ...row('a'), exported: true, render: 'done', upload: 'waiting', publicOnly: true, savedId: 'a' } as SaveRow;
    expect(rowsToPreRender([exported, row('b')], { album: true, file: true }, true).map((item) => item.photo.id)).toEqual(['b']);
  });
  it('labels the Android share button per ten-photo chunk', () => {
    const none = new Set<string>();
    expect(nextAndroidShareIds(ids, none)).toEqual(ids.slice(0, 10));
    expect(nextAndroidShareIds(ids, new Set(ids.slice(0, 20)))).toEqual(ids.slice(20));
    expect(nextAndroidShareIds(ids, new Set(ids))).toEqual([]);
    expect(androidShareLabel(ids.slice(0, 3), none, null)).toBe('공유');
    expect(androidShareLabel(ids.slice(0, 3), none, 3)).toBe('공유 3장');
    expect(androidShareLabel(ids, new Set(ids.slice(0, 10)), null)).toBe('다음 10장 공유 준비');
    expect(androidShareLabel(ids, new Set(ids.slice(0, 20)), 5)).toBe('다음 5장 공유');
    expect(androidShareLabel(ids, new Set(ids), null)).toBeNull();
  });
  it('retries Android photos that failed to render in the next chunk', () => {
    // 첫 묶음에서 p3·p7 렌더 실패 → 공유된 8장만 기록
    const shared = new Set(ids.slice(0, 10).filter((id) => id !== 'p3' && id !== 'p7'));
    expect(nextAndroidShareIds(ids, shared)).toEqual(['p3', 'p7', ...ids.slice(10, 18)]);
    // 마지막에 실패한 장만 남으면 다시 준비할 수 있다
    const almost = new Set(ids.filter((id) => id !== 'p3'));
    expect(nextAndroidShareIds(ids, almost)).toEqual(['p3']);
    expect(androidShareLabel(ids, almost, null)).toBe('다음 1장 공유 준비');
  });
});
