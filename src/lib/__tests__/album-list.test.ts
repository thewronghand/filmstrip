import { afterEach, describe, expect, it, vi } from 'vitest';
import { initialAlbumPages, reduceAlbumPages, renderedFilename, type AlbumItem } from '@/lib/album-gallery';
import { albumSettingsText, bulkDeleteFailureMessage, bulkDownloadNames, cameraName, deleteSequentially, filmName, pruneSelection, savedOnText, takenOnText } from '@/lib/album-list';
import { ALBUM_VIEW_COOKIE, migrateLegacyAlbumViewMode, parseAlbumViewMode, writeAlbumViewMode } from '@/lib/album-view';
import type { Camera, Film } from '@/lib/models';
import { deriveSlots } from '@/lib/slots';

const manual: Camera = { id: 'manual', brand: 'Nikon', model: 'FM2', lens: '50mm' };
const auto: Camera = { id: 'auto', brand: 'Kyocera', model: 'Samurai', lens: '', autoExposure: true, apertureSpec: 'F3.5', shutterSpec: '1/60–1/500s' };
const cameras = [manual, auto];
const films: Film[] = [{ id: 'gold', brand: 'Kodak', name: 'Gold', iso: 200 }];
const item = (id: string, extra: Partial<AlbumItem> = {}): AlbumItem => ({ id, updated_at: '2026-11-23T10:00:00Z', original_key: `o/${id}`, rendered_key: `r/${id}`, thumbnail_key: `t/${id}`, thumbnail_width: 100, thumbnail_height: 100, original_filename: `${id}.jpg`, placeholder: null, is_public: true, ...extra });

afterEach(() => { vi.unstubAllGlobals(); });

describe('album list settings text', () => {
  it('matches the caption strip settings for a manual camera', () => {
    const row = { camera_id: 'manual', iso: '400', aperture: '5.6', shutter: '1/125', slot_overrides: {} };
    expect(albumSettingsText(row, cameras)).toBe('ISO400 F5.6 1/125s');
    expect(albumSettingsText(row, cameras)).toBe(deriveSlots({ date: '', photographer: '', iso: '400', aperture: '5.6', shutter: '1/125', camera: manual }).topLeft);
  });
  it('uses the auto exposure notation and the saved spec choice', () => {
    const row = { camera_id: 'auto', iso: '200', aperture: '8', shutter: '1/250', slot_overrides: {} };
    expect(albumSettingsText(row, cameras)).toBe('ISO200 AUTO (F3.5 1/60–1/500s)');
    expect(albumSettingsText({ ...row, slot_overrides: { exposureSpec: { aperture: false, shutter: true } } }, cameras)).toBe('ISO200 AUTO (1/60–1/500s)');
    expect(albumSettingsText({ ...row, slot_overrides: { exposureSpec: { aperture: false, shutter: false } } }, cameras)).toBe('ISO200 AUTO');
  });
  it('treats a missing camera preset as manual and shows a dash when empty', () => {
    expect(albumSettingsText({ camera_id: 'deleted', iso: '100', aperture: '2', shutter: '', slot_overrides: null }, cameras)).toBe('ISO100 F2');
    expect(albumSettingsText({ camera_id: null }, cameras)).toBe('—');
  });
  it('maps preset names and dates', () => {
    expect(cameraName('manual', cameras)).toBe('Nikon FM2');
    expect(cameraName('deleted', cameras)).toBe('—');
    expect(cameraName(null, cameras)).toBe('—');
    expect(filmName('gold', films)).toBe('Kodak Gold');
    expect(filmName(undefined, films)).toBe('—');
    expect(takenOnText('2026-11-25')).toBe('2026.11.25');
    expect(takenOnText(null)).toBe('—');
  });
  it('formats the saved date in Korea time regardless of the runtime time zone', () => {
    // UTC 20시는 한국 시간으로 다음 날 05시 — 서버(UTC)와 브라우저(KST)가 갈리는 시각
    expect(savedOnText('2026-11-24T20:00:00Z')).toBe('2026.11.25');
    expect(savedOnText('2026-11-24T14:59:59Z')).toBe('2026.11.24');
    expect(savedOnText('2026-12-31T15:00:00Z')).toBe('2027.01.01');
    expect(savedOnText('nope')).toBe('—');
  });
});

describe('album list selection', () => {
  it('keeps the same set when nothing disappeared', () => {
    const selected = new Set(['a', 'b']);
    expect(pruneSelection(selected, ['a', 'b', 'c'])).toBe(selected);
  });
  it('drops ids removed from the album pages', () => {
    let state = reduceAlbumPages(initialAlbumPages, { type: 'loaded', items: [item('a'), item('b'), item('c')] });
    state = reduceAlbumPages(state, { type: 'deleted', id: 'b' });
    const ids = state.pages.flatMap((page) => page.items.map((photo) => photo.id));
    expect([...pruneSelection(new Set(['a', 'b']), ids)]).toEqual(['a']);
  });
  it('keeps selections across a more-page load', () => {
    let state = reduceAlbumPages(initialAlbumPages, { type: 'loaded', items: [item('a')] });
    state = reduceAlbumPages(state, { type: 'more', items: [item('b')] });
    const ids = state.pages.flatMap((page) => page.items.map((photo) => photo.id));
    expect([...pruneSelection(new Set(['a', 'b']), ids)]).toEqual(['a', 'b']);
  });
});

describe('album list bulk delete', () => {
  it('continues after a failure and reports failed ids in order', async () => {
    const removed: string[] = [];
    const progress: number[] = [];
    const result = await deleteSequentially(['a', 'b', 'c'], async (id) => { if (id === 'b') throw new Error('fail'); }, { onDeleted: (id) => removed.push(id), onProgress: (done) => progress.push(done) });
    expect(result.deleted).toEqual(['a', 'c']);
    expect(result.failed).toEqual(['b']);
    expect(result.error).toBeInstanceOf(Error);
    expect(removed).toEqual(['a', 'c']);
    expect(progress).toEqual([1, 2, 3]);
    expect(bulkDeleteFailureMessage(3, result.failed.length)).toBe('3장 중 1장을 삭제하지 못했습니다.');
    expect(bulkDeleteFailureMessage(3, 0)).toBe('');
  });
  it('runs one at a time', async () => {
    let running = 0;
    let max = 0;
    await deleteSequentially(['a', 'b', 'c'], async () => { running++; max = Math.max(max, running); await Promise.resolve(); running--; });
    expect(max).toBe(1);
  });
  it('stops and leaves the rest when inactive', async () => {
    let active = true;
    const result = await deleteSequentially(['a', 'b', 'c'], async () => { active = false; }, { isActive: () => active });
    expect(result.deleted).toEqual(['a']);
    expect(result.failed).toEqual(['b', 'c']);
  });
});

describe('album list download names', () => {
  it('uses the single export name for one photo', () => {
    const photo = item('a', { original_filename: 'roll1-01.tif' });
    expect(bulkDownloadNames([photo])).toEqual([renderedFilename(photo)]);
    expect(bulkDownloadNames([photo])).toEqual(['roll1-01-filmstrip.jpg']);
  });
  it('keeps zip entry names unique', () => {
    expect(bulkDownloadNames([item('a', { original_filename: 'scan.jpg' }), item('b', { original_filename: 'SCAN.png' }), item('c', { original_filename: null })]))
      .toEqual(['scan-filmstrip.jpg', 'SCAN-filmstrip-2.jpg', 'photo-c-filmstrip.jpg']);
  });
});

describe('album view mode memory (cookie)', () => {
  function memoryStorage(initial: Record<string, string>) {
    const store = new Map(Object.entries(initial));
    return { store, getItem: (key: string) => store.get(key) ?? null, removeItem: (key: string) => { store.delete(key); } };
  }
  it('parses the cookie value and falls back to the grid', () => {
    expect(parseAlbumViewMode('list')).toBe('list');
    expect(parseAlbumViewMode('grid')).toBe('grid');
    expect(parseAlbumViewMode(undefined)).toBe('grid');
    expect(parseAlbumViewMode('LIST')).toBe('grid');
  });
  it('writes a long-lived first-party cookie readable by the server', () => {
    const target = { cookie: '' };
    writeAlbumViewMode('list', target);
    expect(target.cookie).toBe(`${ALBUM_VIEW_COOKIE}=list; Path=/; Max-Age=31536000; SameSite=Lax`);
  });
  it('moves the legacy localStorage choice into the cookie once', () => {
    const storage = memoryStorage({ 'filmstrip.album-view': 'list' });
    const target = { cookie: 'other=1' };
    expect(migrateLegacyAlbumViewMode(storage, target)).toBe('list');
    expect(target.cookie).toContain(`${ALBUM_VIEW_COOKIE}=list`);
    expect(storage.store.has('filmstrip.album-view')).toBe(false);
    expect(migrateLegacyAlbumViewMode(storage, target)).toBeNull();
  });
  it('keeps an existing cookie and only clears the legacy value', () => {
    const storage = memoryStorage({ 'filmstrip.album-view': 'list' });
    const target = { cookie: `${ALBUM_VIEW_COOKIE}=grid` };
    expect(migrateLegacyAlbumViewMode(storage, target)).toBeNull();
    expect(target.cookie).toBe(`${ALBUM_VIEW_COOKIE}=grid`);
    expect(storage.store.size).toBe(0);
  });
  it('ignores blocked storage', () => {
    const blocked = { getItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
    expect(migrateLegacyAlbumViewMode(blocked, { cookie: '' })).toBeNull();
  });
});
