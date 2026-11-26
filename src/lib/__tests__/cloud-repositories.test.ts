import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { unzipSync } from 'fflate';
import { CloudTestDb } from '@/lib/__tests__/cloud-test-db';
import type { PresetData, StoredLogo } from '@/lib/models';

const mocks = vi.hoisted(() => ({
  db: null as unknown as import('@/lib/__tests__/cloud-test-db').CloudTestDb,
  upload: vi.fn(), put: vi.fn(), urls: vi.fn(), remove: vi.fn(), loadImage: vi.fn(), download: vi.fn(), drawFrame: vi.fn(), loadFrameFonts: vi.fn(),
}));
vi.mock('@/lib/supabase/browser', () => ({ createClient: () => mocks.db }));
vi.mock('@/lib/download', () => ({ loadImage: mocks.loadImage, downloadBlob: mocks.download }));
vi.mock('@/lib/storage', () => ({ requestUpload: mocks.upload, putToR2: mocks.put, requestDownloadUrls: mocks.urls, deleteObjects: mocks.remove }));
vi.mock('@/lib/frame', () => ({ drawFrame: mocks.drawFrame }));
vi.mock('@/lib/font', () => ({ loadFrameFonts: mocks.loadFrameFonts }));

import { loadAlbumPhoto, prepareAlbumPhoto, saveAlbumPhoto, type AlbumInputs, type RenderedAlbumImages } from '@/lib/album';
import { albumPhotoLabel, deleteAlbumPhoto, editorSnapshot, hasUnsavedEdits, initialAlbumPages, markAlbumPhotoSaved, prepareAlbumExport, prepareAlbumShareBatch, readAlbumPage, reduceAlbumPages, renderedFilename, sharePreparedPhoto, thumbnailKeysToRequest, type AlbumItem, type AlbumTrackedPhoto } from '@/lib/album-gallery';
import { createExportBundle, StreamingZip } from '@/lib/batch-export';
import { deriveSlots, type FrameSlots } from '@/lib/slots';
import { BUILTIN_STRIP_DESIGNS } from '@/lib/strip-design';
import { cameraFromRow, cameraToRow, filmFromRow, filmToRow, logoFromRow, logoToRow } from '@/lib/preset-mapping';
import { clearLogoCache, deletePreset, readPresets, replacePresets, savePreset, selectedLogoOrThrow } from '@/lib/presets-repo';

let files: Map<string, Blob>;
let counter = 0;
const logo = (id: string): StoredLogo => ({ id, blob: new Blob(['image'], { type: 'image/png' }), sourceUrl: 'https://commons.wikimedia.org/wiki/File:Example.png', title: 'File:Example.png' });
const inputs: AlbumInputs = { date: '2026-11-18', cameraId: 'cam', filmId: 'film', iso: '400', aperture: 'F5.6', shutter: '1/500', photographer: 'test', overrides: { topLeft: 'manual', logo: { kind: 'none' } } };
const images: RenderedAlbumImages = { rendered: new Blob(['rendered'], { type: 'image/jpeg' }), renderedWidth: 6000, renderedHeight: 4420, thumbnail: new Blob(['thumb'], { type: 'image/jpeg' }), thumbnailWidth: 1200, thumbnailHeight: 884, placeholder: 'data:image/jpeg;base64,YWJj' };
const original = new Blob(['original bytes'], { type: 'image/png' });
// 저장·불러오기에서 정규화된 디자인 스냅숏(구버전 layout 없음 = 기본)
const designOf = (id: keyof typeof BUILTIN_STRIP_DESIGNS) => ({ design: BUILTIN_STRIP_DESIGNS[id], designId: id });
const CLASSIC = designOf('classic');

beforeEach(() => {
  mocks.db = new CloudTestDb();
  clearLogoCache();
  files = new Map();
  for (const mock of [mocks.upload, mocks.put, mocks.urls, mocks.remove, mocks.loadImage, mocks.download, mocks.drawFrame, mocks.loadFrameFonts]) mock.mockReset();
  mocks.upload.mockImplementation(async (kind: string) => {
    const key = `user/${kind}/test-${++counter}`;
    return { key, url: `https://storage.test/upload/${encodeURIComponent(key)}`, expiresIn: 300 };
  });
  mocks.put.mockImplementation(async (url: string, blob: Blob) => { files.set(decodeURIComponent(url.split('/').at(-1)!), blob); });
  mocks.urls.mockImplementation(async (keys: string[]) => ({ urls: keys.map((key) => ({ key, url: `https://storage.test/download/${encodeURIComponent(key)}` })), expiresIn: 3600 }));
  mocks.remove.mockImplementation(async (keys: string[]) => { for (const key of keys) files.delete(key); });
  mocks.loadImage.mockResolvedValue({ naturalWidth: 6000, naturalHeight: 4000 });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const blob = files.get(decodeURIComponent(url.split('/').at(-1)!));
    return blob ? new Response(blob) : new Response(null, { status: 404 });
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe('preset row mapping', () => {
  it('round-trips string IDs, optional logo references and logo metadata', () => {
    const camera = { id: 'seed-camera', brand: 'Brand', model: 'Model', lens: '', logoId: 'logo' };
    const film = { id: 'film', brand: 'Brand', name: '400', iso: 400 };
    expect(cameraFromRow(cameraToRow(camera))).toEqual(camera);
    expect(filmFromRow(filmToRow(film))).toEqual(film);
    const item = logo('logo');
    const row = logoToRow(item, 'user/logo/key', 123, 45);
    expect(row).toMatchObject({ id: 'logo', storage_key: 'user/logo/key', mime: 'image/png', bytes: 5, width: 123, height: 45, source_url: item.sourceUrl });
    expect(logoFromRow(row, item.blob)).toEqual(item);
  });
});

describe('cloud presets', () => {
  it('stores an uploaded logo through the existing logo object and row path', async () => {
    const uploaded = { ...logo('uploaded'), sourceUrl: '', title: 'my-logo.png' };
    await savePreset('cameras', { id: 'cam', brand: 'Brand', model: 'Model', lens: '', logoId: uploaded.id }, uploaded);
    expect(mocks.upload).toHaveBeenCalledWith('logo', 'image/png', uploaded.blob.size);
    expect(mocks.db.rows.logos[0]).toMatchObject({ id: 'uploaded', source_url: '', title: 'my-logo.png' });
    expect((await readPresets()).logos[0]).toEqual(uploaded);
  });

  it('starts empty and retains a shared logo until the last reference is removed', async () => {
    expect(await readPresets()).toEqual({ cameras: [], films: [], logos: [], failedLogoIds: [] });
    await savePreset('cameras', { id: 'cam', brand: 'Brand', model: 'Model', lens: '', logoId: 'shared' }, logo('shared'));
    await savePreset('films', { id: 'film', brand: 'Brand', name: 'Film', iso: 200, logoId: 'shared' });
    expect((await readPresets()).logos[0].blob.type).toBe('image/png');
    await deletePreset('cameras', 'cam');
    expect(mocks.db.rows.logos).toHaveLength(1);
    expect(files.size).toBe(1);
    await deletePreset('films', 'film');
    expect(mocks.db.rows.logos).toHaveLength(0);
    expect(files.size).toBe(0);
  });

  it('preserves a storage object if another referenced logo row shares its key', async () => {
    await savePreset('cameras', { id: 'cam', brand: 'B', model: 'M', lens: '', logoId: 'used' }, logo('used'));
    const existing = mocks.db.rows.logos[0];
    mocks.db.rows.logos.push({ ...existing, id: 'unused' });
    await savePreset('films', { id: 'film', brand: 'B', name: 'Film', iso: 100 });
    expect(mocks.db.rows.logos.map((row) => row.id)).toEqual(['used']);
    expect(files.has(existing.storage_key as string)).toBe(true);
  });

  it('batches 101 referenced logo URLs and reuses the blobs in memory', async () => {
    const prefix = `batch-${++counter}`;
    for (let i = 0; i < 101; i++) {
      const id = `${prefix}-${i}`; const key = `user/logo/${id}`;
      files.set(key, new Blob(['x'], { type: 'image/png' }));
      mocks.db.rows.logos.push({ id, storage_key: key, mime: 'image/png', bytes: 1, width: 1, height: 1, source_url: 'https://commons.wikimedia.org/', title: id });
      mocks.db.rows.cameras.push({ id, brand: 'B', model: 'M', lens: '', logo_id: id });
    }
    expect((await readPresets()).logos).toHaveLength(101);
    expect(mocks.urls.mock.calls.map((call) => (call[0] as string[]).length)).toEqual([100, 1]);
    await readPresets();
    expect(mocks.urls).toHaveBeenCalledTimes(2);
  });

  it('returns presets and the available logo when another logo fetch fails', async () => {
    for (const id of ['good', 'missing']) {
      const key = `user/logo/${id}`;
      mocks.db.rows.logos.push({ id, storage_key: key, mime: 'image/png', bytes: 1, width: 1, height: 1, source_url: '', title: id });
      mocks.db.rows.cameras.push({ id, brand: 'B', model: id, lens: '', logo_id: id });
    }
    files.set('user/logo/good', new Blob(['x'], { type: 'image/png' }));
    const data = await readPresets();
    expect(data.cameras.map((camera) => camera.id)).toEqual(['good', 'missing']);
    expect(data.logos.map((item) => item.id)).toEqual(['good']);
    expect(data.failedLogoIds).toEqual(['missing']);
    expect(() => selectedLogoOrThrow('missing', data, data.failedLogoIds)).toThrow('로고를 불러오지 못했습니다. 새로고침해 주세요.');
    expect(selectedLogoOrThrow('good', data, data.failedLogoIds)?.id).toBe('good');
    expect(selectedLogoOrThrow(undefined, data, data.failedLogoIds)).toBeUndefined();
    await readPresets();
    expect(mocks.urls.mock.calls.map((call) => call[0])).toEqual([['user/logo/good', 'user/logo/missing'], ['user/logo/missing']]);
    clearLogoCache();
    await readPresets();
    expect(mocks.urls.mock.calls[2][0]).toEqual(['user/logo/good', 'user/logo/missing']);
  });

  it.each([401, 403])('does not retry each logo when the batch is denied with %i', async (status) => {
    for (const id of ['one', 'two']) {
      mocks.db.rows.logos.push({ id, storage_key: `user/logo/${id}`, mime: 'image/png', bytes: 1, width: 1, height: 1, source_url: '', title: id });
      mocks.db.rows.cameras.push({ id, brand: 'B', model: id, lens: '', logo_id: id });
    }
    mocks.urls.mockRejectedValueOnce(Object.assign(new Error('denied'), { status }));
    await expect(readPresets()).rejects.toThrow('denied');
    expect(mocks.urls).toHaveBeenCalledTimes(1);
  });

  it('still retries individual logos when a batch fails for another reason', async () => {
    for (const id of ['one', 'two']) {
      const key = `user/logo/${id}`;
      mocks.db.rows.logos.push({ id, storage_key: key, mime: 'image/png', bytes: 1, width: 1, height: 1, source_url: '', title: id });
      mocks.db.rows.cameras.push({ id, brand: 'B', model: id, lens: '', logo_id: id });
      files.set(key, new Blob(['x'], { type: 'image/png' }));
    }
    mocks.urls.mockRejectedValueOnce(Object.assign(new Error('temporary'), { status: 500 }));
    expect((await readPresets()).logos).toHaveLength(2);
    expect(mocks.urls.mock.calls.map((call) => (call[0] as string[]).length)).toEqual([2, 1, 1]);
  });

  it('does not repopulate the logo cache when logout occurs during the initial database read', async () => {
    mocks.db.rows.logos.push({ id: 'logo', storage_key: 'user/logo/pending', mime: 'image/png', bytes: 1, width: 1, height: 1, source_url: '', title: 'logo' });
    mocks.db.rows.cameras.push({ id: 'cam', brand: 'B', model: 'M', lens: '', logo_id: 'logo' });
    files.set('user/logo/pending', new Blob(['x'], { type: 'image/png' }));
    let release = () => {};
    mocks.db.readGate = new Promise<void>((resolve) => { release = resolve; });
    const pending = readPresets();
    clearLogoCache(); release();
    expect((await pending).logos).toHaveLength(0);
    expect((await readPresets()).logos).toHaveLength(1);
    expect(mocks.urls).toHaveBeenCalledTimes(2);
  });

  it('returns success with a cleanup warning when only logo GC fails', async () => {
    await savePreset('cameras', { id: 'cam', brand: 'B', model: 'M', lens: '', logoId: 'old' }, logo('old'));
    mocks.remove.mockRejectedValueOnce(new Error('cleanup failed'));
    const result = await savePreset('cameras', { id: 'cam', brand: 'B', model: 'Updated', lens: '' });
    expect(result.cleanupFailed).toBe(true);
    expect(mocks.db.rows.cameras[0]).toMatchObject({ model: 'Updated', logo_id: null });
    expect(mocks.db.rows.logos).toHaveLength(1);
  });

  it('cleans replaced old logo keys when restoring fails after logo upsert', async () => {
    await savePreset('cameras', { id: 'cam', brand: 'B', model: 'M', lens: '', logoId: 'same' }, logo('same'));
    const oldKey = mocks.db.rows.logos[0].storage_key as string;
    const backup: PresetData = { cameras: [{ id: 'cam', brand: 'New', model: 'M', lens: '', logoId: 'same' }], films: [], logos: [logo('same')] };
    mocks.db.fault = { table: 'cameras', action: 'upsert', message: 'preset write failed' };
    await expect(replacePresets(backup)).rejects.toThrow('preset write failed');
    const currentKey = mocks.db.rows.logos[0].storage_key as string;
    expect(currentKey).not.toBe(oldKey);
    expect(files.has(currentKey)).toBe(true);
    expect(files.has(oldKey)).toBe(false);
  });

  it('reports backup upload and persistence stages', async () => {
    mocks.put.mockImplementation(async (url: string, blob: Blob, _mime: string, progress?: (percent: number) => void) => {
      progress?.(50); files.set(decodeURIComponent(url.split('/').at(-1)!), blob); progress?.(100);
    });
    const progress = vi.fn();
    await replacePresets({ cameras: [{ id: 'cam', brand: 'B', model: 'M', lens: '', logoId: 'logo' }], films: [], logos: [logo('logo')] }, progress);
    expect(progress).toHaveBeenCalledWith({ stage: 'upload', completed: 0, total: 1, percent: 50 });
    expect(progress).toHaveBeenCalledWith({ stage: 'save', completed: 1, total: 1, percent: 0 });
  });

  it('removes staged objects on failure without hiding the original error', async () => {
    mocks.put.mockRejectedValueOnce(new Error('original PUT failure'));
    await expect(savePreset('cameras', { id: 'cam', brand: 'B', model: 'M', lens: '', logoId: 'new' }, logo('new'))).rejects.toThrow('original PUT failure');
    expect(mocks.remove).toHaveBeenCalledOnce();
    expect(mocks.db.rows.logos).toHaveLength(0);
    expect(mocks.db.rows.cameras).toHaveLength(0);
  });

  it('preserves the upload error even if R2 cleanup also fails', async () => {
    mocks.put.mockRejectedValueOnce(new Error('upload failed'));
    mocks.remove.mockRejectedValueOnce(new Error('cleanup failed'));
    await expect(savePreset('cameras', { id: 'cam', brand: 'B', model: 'M', lens: '', logoId: 'new' }, logo('new'))).rejects.toThrow('upload failed');
  });

  it('cleans an inserted but unreferenced logo if saving its preset fails', async () => {
    mocks.db.fault = { table: 'cameras', action: 'upsert', message: 'preset write failed' };
    await expect(savePreset('cameras', { id: 'cam', brand: 'B', model: 'M', lens: '', logoId: 'new' }, logo('new'))).rejects.toThrow('preset write failed');
    expect(mocks.db.rows.logos).toHaveLength(0);
    expect(files.size).toBe(0);
  });

  it('retains a new logo if a failed response hides a committed preset', async () => {
    mocks.db.fault = { table: 'cameras', action: 'upsert', afterWrite: true, message: 'response lost' };
    await expect(savePreset('cameras', { id: 'cam', brand: 'B', model: 'M', lens: '', logoId: 'new' }, logo('new'))).rejects.toThrow('response lost');
    expect(mocks.db.rows.cameras).toHaveLength(1);
    expect(mocks.db.rows.logos).toHaveLength(1);
    expect(files.size).toBe(1);
  });

  it('retains staged logos when a preset write has an ambiguous transport failure', async () => {
    mocks.db.fault = { table: 'cameras', action: 'upsert', status: 0, message: 'transport unavailable' };
    await expect(savePreset('cameras', { id: 'cam', brand: 'B', model: 'M', lens: '', logoId: 'new' }, logo('new'))).rejects.toThrow('transport unavailable');
    expect(mocks.db.rows.logos).toHaveLength(1);
    expect(files.size).toBe(1);
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it('reuses the same staged logo when retrying an ambiguous save', async () => {
    const selected = logo('retry-logo');
    const camera = { id: 'cam', brand: 'B', model: 'M', lens: '', logoId: selected.id };
    mocks.db.fault = { table: 'cameras', action: 'upsert', status: 0, message: 'transport unavailable' };
    await expect(savePreset('cameras', camera, selected)).rejects.toThrow('transport unavailable');
    await savePreset('cameras', camera, selected);
    expect(mocks.upload).toHaveBeenCalledOnce();
    expect((await readPresets()).cameras).toEqual([camera]);
  });

  it('replaces backup contents with preserved IDs and removes old logo files', async () => {
    await savePreset('cameras', { id: 'seed-camera', brand: 'Old', model: 'Old', lens: '', logoId: 'old-logo' }, logo('old-logo'));
    const oldKey = mocks.db.rows.logos[0].storage_key as string;
    const backup: PresetData = { cameras: [{ id: 'seed-camera', brand: 'New', model: 'New', lens: '35mm', logoId: 'new-logo' }], films: [], logos: [logo('new-logo')] };
    mocks.db.events = [];
    await replacePresets(backup);
    const result = await readPresets();
    expect(result.cameras).toEqual(backup.cameras);
    expect(result.logos.map((item) => item.id)).toEqual(['new-logo']);
    expect(files.has(oldKey)).toBe(false);
    expect(mocks.db.events.some((event) => event.table === 'cameras' && event.action === 'delete')).toBe(false);
  });

  it('does not modify current presets when staging a backup fails', async () => {
    mocks.db.rows.cameras.push({ id: 'existing', brand: 'Old', model: 'M', lens: '', logo_id: null });
    mocks.put.mockRejectedValueOnce(new Error('backup upload failed'));
    const backup: PresetData = { cameras: [{ id: 'new', brand: 'B', model: 'M', lens: '', logoId: 'new-logo' }], films: [], logos: [logo('new-logo')] };
    await expect(replacePresets(backup)).rejects.toThrow('backup upload failed');
    expect(mocks.db.rows.cameras.map((row) => row.id)).toEqual(['existing']);
    expect(mocks.remove).toHaveBeenCalledOnce();
  });
});

describe('album persistence', () => {
  it('uses the assigned album id to update the existing row after an edit', async () => {
    let photos: AlbumTrackedPhoto[] = [{ id: 'editor-a', original, albumId: null }];
    const first = await saveAlbumPhoto({ id: photos[0].albumId, original, originalWidth: 6000, originalHeight: 4000, images, inputs });
    photos = markAlbumPhotoSaved(photos, 'editor-a', first.id, editorSnapshot(original, inputs, deriveSlots(inputs)));
    mocks.upload.mockClear();
    const updated = await saveAlbumPhoto({ id: photos[0].albumId, original, originalWidth: 6000, originalHeight: 4000, images, inputs: { ...inputs, iso: '800' } });
    expect(updated.id).toBe(first.id);
    expect(mocks.db.rows.photos).toHaveLength(1);
    expect(mocks.db.rows.photos[0].iso).toBe('800');
    expect(mocks.upload.mock.calls.map((call) => call[0])).toEqual(['rendered', 'thumbnail']);
  });

  it('reports each image upload and the database stage', async () => {
    mocks.put.mockImplementation(async (url: string, blob: Blob, _mime: string, progress?: (percent: number) => void) => {
      files.set(decodeURIComponent(url.split('/').at(-1)!), blob); progress?.(50); progress?.(100);
    });
    const progress = vi.fn();
    await saveAlbumPhoto({ id: null, original, originalWidth: 6000, originalHeight: 4000, images, inputs }, progress);
    expect(progress).toHaveBeenCalledWith({ stage: 'original', percent: 50 });
    expect(progress).toHaveBeenCalledWith({ stage: 'rendered', percent: 50 });
    expect(progress).toHaveBeenCalledWith({ stage: 'thumbnail', percent: 50 });
    expect(progress).toHaveBeenLastCalledWith({ stage: 'database' });
  });
  it('saves an original and two JPEGs, then loads inputs and missing presets', async () => {
    mocks.db.rows.films.push({ id: 'film' });
    const saved = await saveAlbumPhoto({ id: null, original, originalFilename: 'my-photo.png', originalWidth: 6000, originalHeight: 4000, images, inputs });
    expect(mocks.upload.mock.calls.map((call) => call[0])).toEqual(['original', 'rendered', 'thumbnail']);
    expect(mocks.db.rows.photos[0]).toMatchObject({ id: saved.id, original_mime: 'image/png', original_bytes: original.size, rendered_format: 'jpeg', rendered_width: 6000, thumbnail_width: 1200, placeholder: images.placeholder, slot_overrides: { ...inputs.overrides, ...CLASSIC } });
    const loaded = await loadAlbumPhoto(saved.id);
    expect(loaded.name).toBe('my-photo.png');
    expect(await loaded.original.text()).toBe('original bytes');
    expect(loaded.inputs).toEqual({ ...inputs, cameraId: 'none', overrides: { ...inputs.overrides, ...CLASSIC } });
    expect(mocks.loadImage).toHaveBeenCalledWith(loaded.original);
    mocks.db.rows.cameras.push({ id: 'cam' });
    mocks.db.rows.films = [];
    expect((await loadAlbumPhoto(saved.id)).inputs).toEqual({ ...inputs, filmId: 'none', overrides: { ...inputs.overrides, ...CLASSIC } });
  });

  it.each(['classic', 'film', 'camera', 'photographer'] as const)('persists and restores the %s caption layout', async (layout) => {
    const configured = { ...inputs, overrides: { ...inputs.overrides, layout } };
    const saved = await saveAlbumPhoto({ id: null, original, originalWidth: 6000, originalHeight: 4000, images, inputs: configured });
    // 구버전 layout은 같은 내용의 내장 디자인 스냅숏으로 저장된다
    const expected = { ...inputs.overrides, ...designOf(layout) };
    expect(mocks.db.rows.photos[0].slot_overrides).toEqual(expected);
    const loaded = await loadAlbumPhoto(saved.id);
    expect(loaded.inputs.overrides).toEqual(expected);
  });

  it('normalizes legacy and unknown saved layouts when opening an album photo', async () => {
    const saved = await saveAlbumPhoto({ id: null, original, originalWidth: 6000, originalHeight: 4000, images, inputs });
    for (const overrides of [{ topLeft: 'legacy' }, { topLeft: 'legacy', layout: 'unknown' }, { topLeft: 'legacy', layout: null }]) {
      mocks.db.rows.photos[0].slot_overrides = overrides;
      expect((await loadAlbumPhoto(saved.id)).inputs.overrides).toEqual({ topLeft: 'legacy', ...CLASSIC });
    }
  });

  it('persists the photo transform in slot_overrides and parses it back', async () => {
    const turned = { ...inputs, overrides: { ...inputs.overrides, transform: { rotate: 270 as const, flipX: true } } };
    const saved = await saveAlbumPhoto({ id: null, original, originalWidth: 6000, originalHeight: 4000, images, inputs: turned });
    expect(mocks.db.rows.photos[0].slot_overrides).toEqual({ ...inputs.overrides, ...CLASSIC, transform: { rotate: 270, flipX: true } });
    expect((await loadAlbumPhoto(saved.id)).inputs.overrides).toEqual({ ...inputs.overrides, ...CLASSIC, transform: { rotate: 270, flipX: true } });
    // 기본값은 키를 남기지 않는다
    await saveAlbumPhoto({ id: saved.id, original, originalWidth: 6000, originalHeight: 4000, images, inputs: { ...inputs, overrides: { ...inputs.overrides, transform: { rotate: 0, flipX: false } } } });
    expect(mocks.db.rows.photos[0].slot_overrides).not.toHaveProperty('transform');
  });

  it('reads legacy and invalid saved transforms as no transform', async () => {
    const saved = await saveAlbumPhoto({ id: null, original, originalWidth: 6000, originalHeight: 4000, images, inputs });
    for (const transform of [undefined, null, { rotate: 45, flipX: false }, { rotate: 90 }, 'left']) {
      mocks.db.rows.photos[0].slot_overrides = { topLeft: 'legacy', transform };
      expect((await loadAlbumPhoto(saved.id)).inputs.overrides).toEqual({ topLeft: 'legacy', ...CLASSIC });
    }
  });

  it.each(['classic', 'film', 'camera', 'photographer'] as const)('uses the shared %s layout for every batch album image and exported file', async (layout) => {
    const batchInputs: AlbumInputs = { ...inputs, overrides: { layout } };
    const slots = deriveSlots({
      ...batchInputs,
      camera: { id: 'cam', brand: 'Kyocera', model: 'Samurai', lens: '35mm' },
      film: { id: 'film', brand: 'Fuji', name: 'C200', iso: 200 },
    }, batchInputs.overrides);
    const photos = [
      { name: 'first.jpg', original: new Blob(['first'], { type: 'image/jpeg' }) },
      { name: 'second.jpg', original: new Blob(['second'], { type: 'image/jpeg' }) },
    ];
    const removeAttribute = vi.fn();
    mocks.loadImage.mockResolvedValue({ naturalWidth: 6000, naturalHeight: 4000, removeAttribute });
    mocks.drawFrame.mockImplementation((context: { frame: string }, _image: HTMLImageElement, drawnSlots: FrameSlots) => { context.frame = JSON.stringify(drawnSlots); });
    vi.stubGlobal('document', { createElement: () => {
      const context = { frame: '', drawImage: vi.fn() };
      return {
        width: 0, height: 0, getContext: () => context,
        toBlob: (callback: (blob: Blob) => void, type: string) => callback(new Blob([context.frame], { type })),
      };
    } });
    const prepared = [];
    for (const photo of photos) prepared.push(await prepareAlbumPhoto(photo, batchInputs, slots, new Map()));
    expect(mocks.drawFrame.mock.calls.map((call) => call[2])).toEqual([slots, slots]);
    expect(removeAttribute).toHaveBeenCalledTimes(2);
    for (const item of prepared) {
      expect(item.inputs).toBe(batchInputs);
      await saveAlbumPhoto({ id: null, original: item.photo.original, originalFilename: item.photo.name, originalWidth: item.width, originalHeight: item.height, images: item.images, inputs: item.inputs });
    }
    expect(mocks.db.rows.photos.map((row) => row.slot_overrides)).toEqual([designOf(layout), designOf(layout)]);
    for (const row of mocks.db.rows.photos) expect(await files.get(row.rendered_key as string)?.text()).toBe(JSON.stringify(slots));
    const bundle = createExportBundle(prepared.map((item) => ({ name: item.photo.name, blob: item.images.rendered })));
    expect(bundle.files).toHaveLength(2);
    for (const file of bundle.files) expect(await file.text()).toBe(JSON.stringify(slots));
    const zip = await StreamingZip.create();
    for (const file of bundle.files) await zip.add(file.name, file);
    const archive = unzipSync(new Uint8Array(await (await zip.finish()).arrayBuffer()));
    expect(Object.keys(archive)).toHaveLength(2);
    for (const bytes of Object.values(archive)) expect(new TextDecoder().decode(bytes)).toBe(JSON.stringify(slots));
  });

  it('overwrites derivatives after the row update while preserving the original', async () => {
    const saved = await saveAlbumPhoto({ id: null, original, originalWidth: 6000, originalHeight: 4000, images, inputs });
    const previous = { ...mocks.db.rows.photos[0] };
    mocks.upload.mockClear(); mocks.remove.mockClear();
    mocks.remove.mockImplementationOnce(async (keys: string[]) => {
      expect(mocks.db.rows.photos[0].rendered_key).not.toBe(previous.rendered_key);
      expect(mocks.db.rows.photos[0].thumbnail_key).not.toBe(previous.thumbnail_key);
      for (const key of keys) files.delete(key);
    });
    const result = await saveAlbumPhoto({ id: saved.id, original, originalWidth: 6000, originalHeight: 4000, images, inputs: { ...inputs, iso: '800' } });
    const current = mocks.db.rows.photos[0];
    expect(result.cleanupFailed).toBe(false);
    expect(mocks.upload.mock.calls.map((call) => call[0])).toEqual(['rendered', 'thumbnail']);
    expect(current.original_key).toBe(previous.original_key);
    expect(current.iso).toBe('800');
    expect(mocks.remove).toHaveBeenCalledWith([previous.rendered_key, previous.thumbnail_key]);
    expect(files.has(previous.original_key as string)).toBe(true);
  });

  it('cleans only the new derivatives when an overwrite fails before committing', async () => {
    const saved = await saveAlbumPhoto({ id: null, original, originalWidth: 6000, originalHeight: 4000, images, inputs });
    const previous = { ...mocks.db.rows.photos[0] };
    mocks.db.fault = { table: 'photos', action: 'update', message: 'write failed' };
    mocks.remove.mockClear();
    await expect(saveAlbumPhoto({ id: saved.id, original, originalWidth: 6000, originalHeight: 4000, images, inputs })).rejects.toThrow('write failed');
    expect(mocks.db.rows.photos[0]).toEqual(previous);
    expect(files.has(previous.original_key as string)).toBe(true);
    expect(files.has(previous.rendered_key as string)).toBe(true);
    expect(files.has(previous.thumbnail_key as string)).toBe(true);
    expect(mocks.remove.mock.calls[0][0]).not.toContain(previous.rendered_key);
  });

  it('cleans all newly allocated keys when an upload fails before a database write', async () => {
    mocks.put.mockImplementationOnce(async (url: string, blob: Blob) => { files.set(decodeURIComponent(url.split('/').at(-1)!), blob); });
    mocks.put.mockRejectedValueOnce(new Error('render upload failed'));
    await expect(saveAlbumPhoto({ id: null, original, originalWidth: 6000, originalHeight: 4000, images, inputs })).rejects.toThrow('render upload failed');
    expect(mocks.db.rows.photos).toHaveLength(0);
    expect((mocks.remove.mock.calls[0][0] as string[])).toHaveLength(2);
    expect(files.size).toBe(0);
  });

  it('does not delete staged files when an ambiguous database result cannot be read back', async () => {
    const saved = await saveAlbumPhoto({ id: null, original, originalWidth: 6000, originalHeight: 4000, images, inputs });
    mocks.db.faults = [
      { table: 'photos', action: 'update', message: 'write failed' },
      { table: 'photos', action: 'select', message: 'read unavailable' },
    ];
    // The first read obtains the original row; fail the later read after the write attempt.
    const select = mocks.db.faults.pop()!;
    mocks.put.mockImplementationOnce(async (url: string, blob: Blob) => { files.set(decodeURIComponent(url.split('/').at(-1)!), blob); });
    mocks.put.mockImplementationOnce(async (url: string, blob: Blob) => {
      files.set(decodeURIComponent(url.split('/').at(-1)!), blob);
      mocks.db.faults.push(select);
    });
    mocks.remove.mockClear();
    await expect(saveAlbumPhoto({ id: saved.id, original, originalWidth: 6000, originalHeight: 4000, images, inputs })).rejects.toThrow('write failed');
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(files.size).toBe(5);
  });

  it('retains staged files when a write may still commit after a transport failure', async () => {
    const saved = await saveAlbumPhoto({ id: null, original, originalWidth: 6000, originalHeight: 4000, images, inputs });
    mocks.db.fault = { table: 'photos', action: 'update', status: 0, message: 'transport unavailable' };
    mocks.remove.mockClear();
    await expect(saveAlbumPhoto({ id: saved.id, original, originalWidth: 6000, originalHeight: 4000, images, inputs })).rejects.toThrow('transport unavailable');
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(files.size).toBe(5);
  });

  it('reuses a new-photo ID on retry and avoids uploading the original again', async () => {
    const first = await saveAlbumPhoto({ id: null, newId: 'fixed-photo-id', original, originalWidth: 6000, originalHeight: 4000, images, inputs });
    mocks.upload.mockClear();
    const retried = await saveAlbumPhoto({ id: null, newId: 'fixed-photo-id', original, originalWidth: 6000, originalHeight: 4000, images, inputs });
    expect(retried.id).toBe(first.id);
    expect(mocks.db.rows.photos).toHaveLength(1);
    expect(mocks.upload.mock.calls.map((call) => call[0])).toEqual(['rendered', 'thumbnail']);
  });

  it('keeps new derivatives and handles a lost response after a committed update', async () => {
    const saved = await saveAlbumPhoto({ id: null, original, originalWidth: 6000, originalHeight: 4000, images, inputs });
    const previous = { ...mocks.db.rows.photos[0] };
    mocks.db.fault = { table: 'photos', action: 'update', afterWrite: true, message: 'response lost' };
    const result = await saveAlbumPhoto({ id: saved.id, original, originalWidth: 6000, originalHeight: 4000, images, inputs });
    const current = mocks.db.rows.photos[0];
    expect(result).toEqual({ id: saved.id, cleanupFailed: false });
    expect(files.has(current.rendered_key as string)).toBe(true);
    expect(files.has(current.thumbnail_key as string)).toBe(true);
    expect(files.has(previous.rendered_key as string)).toBe(false);
  });

  it('reports old-file cleanup failure without removing the committed files', async () => {
    const saved = await saveAlbumPhoto({ id: null, original, originalWidth: 6000, originalHeight: 4000, images, inputs });
    mocks.remove.mockRejectedValueOnce(new Error('delete unavailable'));
    const result = await saveAlbumPhoto({ id: saved.id, original, originalWidth: 6000, originalHeight: 4000, images, inputs });
    const current = mocks.db.rows.photos[0];
    expect(result.cleanupFailed).toBe(true);
    expect(files.has(current.original_key as string)).toBe(true);
    expect(files.has(current.rendered_key as string)).toBe(true);
    expect(files.has(current.thumbnail_key as string)).toBe(true);
  });
});

describe('album gallery', () => {
  const item: AlbumItem = { id: 'photo-id', updated_at: '2026-11-18', original_key: 'user/original/x', rendered_key: 'user/rendered/y', thumbnail_key: 'user/thumbnail/z', thumbnail_width: 1200, thumbnail_height: 900, original_filename: '원본.png', placeholder: null, is_public: true };

  it('loads thirty records at a time in latest updated order', async () => {
    mocks.db.rows.photos = Array.from({ length: 35 }, (_, index) => ({ ...item, id: String(index).padStart(2, '0'), updated_at: `2026-11-${String(index + 1).padStart(2, '0')}` }));
    const first = await readAlbumPage(0); const second = await readAlbumPage(30);
    expect(first).toHaveLength(30); expect(second).toHaveLength(5);
    expect(first[0].id).toBe('34'); expect(second.at(-1)?.id).toBe('00');
  });

  it('keeps the row for retry if object deletion fails, then removes objects before the row', async () => {
    mocks.db.rows.photos.push({ ...item });
    mocks.remove.mockRejectedValueOnce(new Error('storage failure'));
    await expect(deleteAlbumPhoto(item.id)).rejects.toThrow('storage failure');
    expect(mocks.db.rows.photos).toHaveLength(1);
    mocks.remove.mockImplementationOnce(async (keys: string[]) => { expect(mocks.db.rows.photos).toHaveLength(1); expect(keys).toEqual([item.original_key, item.rendered_key, item.thumbnail_key]); });
    await deleteAlbumPhoto(item.id);
    expect(mocks.db.rows.photos).toHaveLength(0);
  });

  it('uses the original filename and defaults desktop Chrome to a download', async () => {
    expect(renderedFilename(item)).toBe('원본-filmstrip.jpg');
    files.set(item.rendered_key, new Blob(['image'], { type: 'image/jpeg' }));
    const share = vi.fn();
    vi.stubGlobal('navigator', { userAgent: 'Chrome on Windows', platform: 'Win32', maxTouchPoints: 0, canShare: () => true, share });
    expect(await prepareAlbumExport(item)).toEqual({ kind: 'downloaded' });
    expect(mocks.urls).toHaveBeenCalledWith([item.rendered_key], '원본-filmstrip.jpg');
    expect(mocks.download).toHaveBeenCalledOnce(); expect(share).not.toHaveBeenCalled();
  });

  it('prepares first and calls share synchronously on the next action', async () => {
    files.set(item.rendered_key, new Blob(['image'], { type: 'image/jpeg' }));
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { userAgent: 'iPhone', platform: 'iPhone', maxTouchPoints: 5, canShare: ({ files }: { files: File[] }) => files[0].name === '원본-filmstrip.jpg', share });
    const prepared = await prepareAlbumExport(item);
    expect(prepared.kind).toBe('share'); expect(share).not.toHaveBeenCalled();
    if (prepared.kind !== 'share') throw new Error('공유 준비 실패');
    const promise = sharePreparedPhoto(prepared);
    expect(share).toHaveBeenCalledOnce();
    expect(await promise).toBe('shared'); expect(mocks.download).not.toHaveBeenCalled();
    share.mockRejectedValueOnce(new DOMException('cancelled', 'AbortError'));
    expect(await sharePreparedPhoto(prepared)).toBe('cancelled');
    expect(mocks.download).not.toHaveBeenCalled();
    // iPadOS 데스크톱 모드(MacIntel + 터치)도 공유
    vi.stubGlobal('navigator', { userAgent: 'Desktop Safari', platform: 'MacIntel', maxTouchPoints: 5, canShare: () => true, share });
    expect((await prepareAlbumExport(item)).kind).toBe('share');
  });

  it('falls back to download when the prepared share loses activation', async () => {
    files.set(item.rendered_key, new Blob(['image'], { type: 'image/jpeg' }));
    const share = vi.fn().mockRejectedValue(new DOMException('not permitted', 'NotAllowedError'));
    vi.stubGlobal('navigator', { userAgent: 'iPhone', platform: 'iPhone', maxTouchPoints: 5, canShare: () => true, share });
    const prepared = await prepareAlbumExport(item);
    if (prepared.kind !== 'share') throw new Error('공유 준비 실패');
    expect(await sharePreparedPhoto(prepared)).toBe('downloaded');
    expect(mocks.download).toHaveBeenCalledWith(prepared.files[0], '원본-filmstrip.jpg');
  });

  it('on Android downloads the JPEG for save and prepares a share only for share', async () => {
    files.set(item.rendered_key, new Blob(['image'], { type: 'image/jpeg' }));
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S928N) Chrome/131', platform: 'Linux armv8l', maxTouchPoints: 5, canShare: () => true, share });
    expect(await prepareAlbumExport(item, undefined, 'save')).toEqual({ kind: 'downloaded' });
    expect(mocks.download).toHaveBeenCalledOnce();
    const prepared = await prepareAlbumExport(item, undefined, 'share');
    expect(prepared.kind).toBe('share');
    expect(mocks.download).toHaveBeenCalledOnce(); expect(share).not.toHaveBeenCalled();
    // iOS는 intent와 무관하게 공유
    vi.stubGlobal('navigator', { userAgent: 'iPhone', platform: 'iPhone', maxTouchPoints: 5, canShare: () => true, share });
    expect((await prepareAlbumExport(item, undefined, 'save')).kind).toBe('share');
  });

  it('prepares a share batch and downloads each JPEG separately when the share fails', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const items = ['a', 'b', 'c'].map((id) => ({ ...item, id, rendered_key: `rendered/${id}` }));
    for (const entry of items) files.set(entry.rendered_key, new Blob([entry.id], { type: 'image/jpeg' }));
    const share = vi.fn().mockRejectedValue(new DOMException('not permitted', 'NotAllowedError'));
    vi.stubGlobal('navigator', { userAgent: 'iPhone', platform: 'iPhone', maxTouchPoints: 5, canShare: () => true, share });
    const prepared = await prepareAlbumShareBatch(items, ['a.jpg', 'b.jpg', 'c.jpg']);
    if (prepared.kind !== 'share') throw new Error('공유 준비 실패');
    expect(prepared.photoIds).toEqual(['a', 'b', 'c']);
    expect(prepared.files.map((file) => file.name)).toEqual(['a.jpg', 'b.jpg', 'c.jpg']);
    const result = sharePreparedPhoto(prepared);
    expect(share).toHaveBeenCalledWith({ files: prepared.files });
    await vi.runAllTimersAsync();
    expect(await result).toBe('downloaded');
    expect(mocks.download.mock.calls.map((call) => call[1])).toEqual(['a.jpg', 'b.jpg', 'c.jpg']);
    // 언마운트(isActive 거짓) 뒤에는 남은 장을 받지 않는다
    mocks.download.mockClear();
    let active = true;
    const stopped = sharePreparedPhoto(prepared, () => active);
    await vi.advanceTimersByTimeAsync(0);
    active = false;
    await vi.runAllTimersAsync();
    expect(await stopped).toBe('downloaded');
    expect(mocks.download).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it('falls back to a download when a mobile file share is unsupported', async () => {
    files.set(item.rendered_key, new Blob(['image'], { type: 'image/jpeg' }));
    vi.stubGlobal('navigator', { userAgent: 'Android', platform: 'Linux', maxTouchPoints: 5, canShare: () => false, share: vi.fn() });
    expect(await prepareAlbumExport(item)).toEqual({ kind: 'downloaded' });
    expect(mocks.download).toHaveBeenCalledOnce();
  });

  it('keeps loaded pages and the correct offset when inserting, updating and deleting', () => {
    const first = Array.from({ length: 30 }, (_, i) => ({ ...item, id: `first-${i}` }));
    const second = Array.from({ length: 30 }, (_, i) => ({ ...item, id: `second-${i}` }));
    let state = reduceAlbumPages(initialAlbumPages, { type: 'loaded', items: first });
    state = reduceAlbumPages(state, { type: 'more', items: second });
    const laterPage = state.pages[1];
    state = reduceAlbumPages(state, { type: 'saved', kind: 'insert', item: { ...item, id: 'new' } });
    expect(state.pages[0].items[0].id).toBe('new'); expect(state.pages[1]).toBe(laterPage); expect(state.offset).toBe(61);
    const firstPage = state.pages[0];
    state = reduceAlbumPages(state, { type: 'saved', kind: 'update', item: { ...second[2], thumbnail_key: 'new-key' } });
    expect(state.pages[0]).toBe(firstPage); expect(state.pages[1].items[2].thumbnail_key).toBe('new-key');
    state = reduceAlbumPages(state, { type: 'deleted', id: 'second-2' });
    expect(state.pages[0]).toBe(firstPage); expect(state.pages[1].items).toHaveLength(29); expect(state.offset).toBe(60);
  });

  it('keeps the next page identity when the preceding page becomes empty', () => {
    let state = reduceAlbumPages(initialAlbumPages, { type: 'loaded', items: [{ ...item, id: 'first' }] });
    state = reduceAlbumPages(state, { type: 'more', items: [{ ...item, id: 'second' }] });
    const secondPage = state.pages[1];
    state = reduceAlbumPages(state, { type: 'deleted', id: 'first' });
    expect(state.pages).toEqual([secondPage]);
    expect(state.pages[0]).toBe(secondPage);
    expect(state.pages[0].id).toBe(secondPage.id);
  });

  it('requests only uncached thumbnails on page additions and renews cached keys on demand', () => {
    const cached = { a: 'url-a', b: 'url-b' };
    expect(thumbnailKeysToRequest(['a', 'b', 'c', 'c'], cached, new Set(), false)).toEqual(['c']);
    expect(thumbnailKeysToRequest(['a', 'b', 'c'], cached, new Set(['b']), true)).toEqual(['a', 'c']);
    expect(albumPhotoLabel({ ...item, original_filename: null, taken_on: '2024-06-01' })).toBe('2024-06-01');
    expect(albumPhotoLabel(item)).toBe('원본.png');
  });

  it('compares the saved photo and input snapshot before opening another image', () => {
    const slots = deriveSlots(inputs, inputs.overrides);
    const saved = editorSnapshot(original, inputs, slots);
    expect(hasUnsavedEdits(editorSnapshot(original, { ...inputs }, slots), saved)).toBe(false);
    expect(hasUnsavedEdits(editorSnapshot(original, { ...inputs, iso: '800' }, slots), saved)).toBe(true);
    expect(hasUnsavedEdits(editorSnapshot(original, { ...inputs, overrides: { topLeft: '수정' } }, slots), saved)).toBe(true);
    expect(hasUnsavedEdits(editorSnapshot(original, inputs, { ...slots, topRight: '변경된 프리셋' }), saved)).toBe(true);
    expect(hasUnsavedEdits(editorSnapshot(new Blob(['other']), inputs, slots), saved)).toBe(true);
    expect(hasUnsavedEdits(null, saved)).toBe(false);
    expect(hasUnsavedEdits(editorSnapshot(original, inputs, slots), null)).toBe(true);
    const emptyEditor = editorSnapshot(null, inputs, slots);
    expect(hasUnsavedEdits(editorSnapshot(null, inputs, slots), emptyEditor)).toBe(false);
    expect(hasUnsavedEdits(editorSnapshot(null, { ...inputs, iso: '800' }, slots), emptyEditor)).toBe(true);
    expect(hasUnsavedEdits(editorSnapshot(original, inputs, slots), emptyEditor)).toBe(true);
  });
});
