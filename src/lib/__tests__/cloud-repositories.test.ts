import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudTestDb } from '@/lib/__tests__/cloud-test-db';
import type { PresetData, StoredLogo } from '@/lib/models';

const mocks = vi.hoisted(() => ({
  db: null as unknown as import('@/lib/__tests__/cloud-test-db').CloudTestDb,
  upload: vi.fn(), put: vi.fn(), urls: vi.fn(), remove: vi.fn(), loadImage: vi.fn(),
}));
vi.mock('@/lib/supabase/browser', () => ({ createClient: () => mocks.db }));
vi.mock('@/lib/download', () => ({ loadImage: mocks.loadImage }));
vi.mock('@/lib/storage', () => ({ requestUpload: mocks.upload, putToR2: mocks.put, requestDownloadUrls: mocks.urls, deleteObjects: mocks.remove }));

import { loadAlbumPhoto, saveAlbumPhoto, type AlbumInputs, type RenderedAlbumImages } from '@/lib/album';
import { cameraFromRow, cameraToRow, filmFromRow, filmToRow, logoFromRow, logoToRow } from '@/lib/preset-mapping';
import { deletePreset, readPresets, replacePresets, savePreset } from '@/lib/presets-repo';

let files: Map<string, Blob>;
let counter = 0;
const logo = (id: string): StoredLogo => ({ id, blob: new Blob(['image'], { type: 'image/png' }), sourceUrl: 'https://commons.wikimedia.org/wiki/File:Example.png', title: 'File:Example.png' });
const inputs: AlbumInputs = { date: '2026-11-18', cameraId: 'cam', filmId: 'film', iso: '400', aperture: 'F5.6', shutter: '1/500', photographer: 'test', overrides: { topLeft: 'manual', logo: { kind: 'none' } } };
const images: RenderedAlbumImages = { rendered: new Blob(['rendered'], { type: 'image/jpeg' }), renderedWidth: 6000, renderedHeight: 4420, thumbnail: new Blob(['thumb'], { type: 'image/jpeg' }), thumbnailWidth: 1200, thumbnailHeight: 884 };
const original = new Blob(['original bytes'], { type: 'image/png' });

beforeEach(() => {
  mocks.db = new CloudTestDb();
  files = new Map();
  for (const mock of [mocks.upload, mocks.put, mocks.urls, mocks.remove, mocks.loadImage]) mock.mockReset();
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
  it('starts empty and retains a shared logo until the last reference is removed', async () => {
    expect(await readPresets()).toEqual({ cameras: [], films: [], logos: [] });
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
  it('saves an original and two JPEGs, then loads inputs and missing presets', async () => {
    mocks.db.rows.films.push({ id: 'film' });
    const saved = await saveAlbumPhoto({ id: null, original, originalWidth: 6000, originalHeight: 4000, images, inputs });
    expect(mocks.upload.mock.calls.map((call) => call[0])).toEqual(['original', 'rendered', 'thumbnail']);
    expect(mocks.db.rows.photos[0]).toMatchObject({ id: saved.id, original_mime: 'image/png', original_bytes: original.size, rendered_format: 'jpeg', rendered_width: 6000, thumbnail_width: 1200, slot_overrides: inputs.overrides });
    const loaded = await loadAlbumPhoto(saved.id);
    expect(await loaded.original.text()).toBe('original bytes');
    expect(loaded.inputs).toEqual({ ...inputs, cameraId: 'none' });
    expect(mocks.loadImage).toHaveBeenCalledWith(loaded.original);
    mocks.db.rows.cameras.push({ id: 'cam' });
    mocks.db.rows.films = [];
    expect((await loadAlbumPhoto(saved.id)).inputs).toEqual({ ...inputs, filmId: 'none' });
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
