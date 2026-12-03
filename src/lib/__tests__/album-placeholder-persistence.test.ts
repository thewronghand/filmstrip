import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudTestDb } from '@/lib/__tests__/cloud-test-db';
import type { AlbumInputs, RenderedAlbumImages } from '@/lib/album';

const mocks = vi.hoisted(() => ({
  db: null as unknown as CloudTestDb,
  upload: vi.fn(), remove: vi.fn(),
}));
vi.mock('@/lib/supabase/browser', () => ({ createClient: () => mocks.db }));
vi.mock('@/lib/storage-objects', () => ({ uploadObject: mocks.upload, deleteObjectBatches: mocks.remove, downloadObjects: vi.fn() }));

const item = { id: 'photo', updated_at: '2026-11-23', original_key: 'original/old', rendered_key: 'rendered/old', thumbnail_key: 'thumbnail/old', thumbnail_width: 1200, thumbnail_height: 800, original_filename: 'photo.jpg' };
const inputs: AlbumInputs = { date: '', cameraId: 'none', filmId: 'none', iso: '', aperture: '', shutter: '', photographer: '', overrides: {} };
const images: RenderedAlbumImages = { rendered: new Blob(['r']), renderedWidth: 600, renderedHeight: 400, thumbnail: new Blob(['t']), thumbnailWidth: 600, thumbnailHeight: 400, placeholder: 'data:image/jpeg;base64,YWJj' };
const input = { original: new Blob(['original'], { type: 'image/jpeg' }), originalWidth: 600, originalHeight: 400, images, inputs };

beforeEach(() => {
  vi.resetModules();
  mocks.db = new CloudTestDb();
  mocks.upload.mockReset().mockImplementation(async (kind: string) => `${kind}/new`);
  mocks.remove.mockReset().mockResolvedValue(undefined);
});

describe('placeholder column compatibility', () => {
  it('requests placeholders in page and single-photo reads', async () => {
    mocks.db.rows.photos.push({ ...item, placeholder: images.placeholder });
    const { readAlbumPage, readAlbumItem } = await import('@/lib/album-gallery');
    expect((await readAlbumPage(0))[0].placeholder).toBe(images.placeholder);
    expect((await readAlbumItem(item.id)).placeholder).toBe(images.placeholder);
    expect(mocks.db.events.map((event) => event.columns)).toEqual([expect.stringMatching(/,placeholder,glow$/), expect.stringMatching(/,placeholder,glow$/)]);
  });

  it('retries a missing page column once and disables later reads and writes for the session', async () => {
    mocks.db.rows.photos.push({ ...item });
    mocks.db.fault = { table: 'photos', action: 'select', code: '42703', message: 'column photos.placeholder does not exist' };
    const { readAlbumPage, readAlbumItem } = await import('@/lib/album-gallery');
    const { saveAlbumPhoto } = await import('@/lib/album');
    expect((await readAlbumPage(0))[0].placeholder).toBeNull();
    expect((await readAlbumItem(item.id)).placeholder).toBeNull();
    await saveAlbumPhoto({ ...input, id: null });
    const selects = mocks.db.events.filter((event) => event.action === 'select');
    expect(selects.map((event) => event.columns.includes('placeholder'))).toEqual([true, false, false]);
    expect(mocks.db.events.find((event) => event.action === 'insert')!.input).not.toHaveProperty('placeholder');
  });

  it('retries a missing single-photo column with the base columns', async () => {
    mocks.db.rows.photos.push({ ...item });
    mocks.db.fault = { table: 'photos', action: 'select', code: 'PGRST204', message: "Could not find the 'placeholder' column of 'photos' in the schema cache" };
    const { readAlbumItem } = await import('@/lib/album-gallery');
    expect((await readAlbumItem(item.id)).placeholder).toBeNull();
    expect(mocks.db.events.map((event) => event.columns.includes('placeholder'))).toEqual([true, false]);
  });

  it.each(['insert', 'update'] as const)('retries a missing column on %s without re-uploading images', async (action) => {
    if (action === 'update') mocks.db.rows.photos.push({ ...item });
    mocks.db.fault = { table: 'photos', action, code: 'PGRST204', message: "Could not find the 'placeholder' column of 'photos' in the schema cache" };
    const { saveAlbumPhoto } = await import('@/lib/album');
    await saveAlbumPhoto({ ...input, id: action === 'update' ? item.id : null });
    const writes = mocks.db.events.filter((event) => event.action === action);
    expect(writes).toHaveLength(2);
    expect(writes[0].input).toHaveProperty('placeholder', images.placeholder);
    expect(writes[1].input).not.toHaveProperty('placeholder');
    expect(mocks.upload).toHaveBeenCalledTimes(action === 'insert' ? 3 : 2);
    const { readAlbumPage } = await import('@/lib/album-gallery');
    await readAlbumPage(0);
    expect(mocks.db.events.at(-1)?.columns).not.toContain('placeholder');
  });

  it('does not hide an unrelated missing-column error', async () => {
    mocks.db.fault = { table: 'photos', action: 'select', code: '42703', message: 'column photos.original_filename does not exist' };
    const { readAlbumPage } = await import('@/lib/album-gallery');
    await expect(readAlbumPage(0)).rejects.toThrow('original_filename');
    expect(mocks.db.events).toHaveLength(1);
  });
});
