import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudTestDb } from '@/lib/__tests__/cloud-test-db';
import type { AlbumInputs, RenderedAlbumImages } from '@/lib/album';
import type { Glow } from '@/lib/glow';

// photos.glow(0007) — 저장 시 함께 쓰고, 칸이 없는 DB(적용 전)에서는 placeholder처럼 그 칸만 빼고 동작한다
const mocks = vi.hoisted(() => ({
  db: null as unknown as CloudTestDb,
  upload: vi.fn(), remove: vi.fn(),
}));
vi.mock('@/lib/supabase/browser', () => ({ createClient: () => mocks.db }));
vi.mock('@/lib/storage-objects', () => ({ uploadObject: mocks.upload, deleteObjectBatches: mocks.remove, downloadObjects: vi.fn() }));

const glow: Glow = { v: 1, base: '#aabbcc', blobs: [{ c: '#112233', x: 0.5, y: 0.5, rx: 0.5, ry: 0.42, a: 0 }] };
const item = { id: 'photo', updated_at: '2026-11-23', original_key: 'original/old', rendered_key: 'rendered/old', thumbnail_key: 'thumbnail/old', thumbnail_width: 1200, thumbnail_height: 800, original_filename: 'photo.jpg' };
const inputs: AlbumInputs = { date: '', cameraId: 'none', filmId: 'none', iso: '', aperture: '', shutter: '', photographer: '', overrides: {} };
const images: RenderedAlbumImages = { rendered: new Blob(['r']), renderedWidth: 600, renderedHeight: 400, thumbnail: new Blob(['t']), thumbnailWidth: 600, thumbnailHeight: 400, placeholder: 'data:image/jpeg;base64,YWJj', glow };
const input = { original: new Blob(['original'], { type: 'image/jpeg' }), originalWidth: 600, originalHeight: 400, images, inputs };

beforeEach(() => {
  vi.resetModules();
  mocks.db = new CloudTestDb();
  mocks.upload.mockReset().mockImplementation(async (kind: string) => `${kind}/new`);
  mocks.remove.mockReset().mockResolvedValue(undefined);
});

describe('glow column', () => {
  it('saves the glow with the photo and reads back only valid values', async () => {
    const { saveAlbumPhoto } = await import('@/lib/album');
    await saveAlbumPhoto({ ...input, id: null });
    expect(mocks.db.events.find((event) => event.action === 'insert')!.input).toHaveProperty('glow', glow);
    mocks.db.rows.photos.push({ ...item, id: 'broken', glow: { v: 1, base: '#zzzzzz', blobs: [] } });
    const { readAlbumPage } = await import('@/lib/album-gallery');
    const page = await readAlbumPage(0);
    expect(page.find((row) => row.id === 'broken')?.glow).toBeNull();
    expect(page.find((row) => row.id !== 'broken')?.glow).toEqual(glow);
  });

  it('writes null when the glow could not be computed (an update clears the stale glow)', async () => {
    mocks.db.rows.photos.push({ ...item, glow });
    const { saveAlbumPhoto } = await import('@/lib/album');
    await saveAlbumPhoto({ ...input, images: { ...images, glow: null }, id: item.id });
    expect(mocks.db.events.find((event) => event.action === 'update')!.input).toHaveProperty('glow', null);
  });

  it('reads and writes without the glow column before 0007 is applied', async () => {
    mocks.db.rows.photos.push({ ...item });
    mocks.db.fault = { table: 'photos', action: 'select', code: '42703', message: 'column photos.glow does not exist' };
    const { readAlbumPage } = await import('@/lib/album-gallery');
    const { saveAlbumPhoto } = await import('@/lib/album');
    expect((await readAlbumPage(0))[0].glow).toBeNull();
    await saveAlbumPhoto({ ...input, id: null });
    const selects = mocks.db.events.filter((event) => event.action === 'select');
    expect(selects.map((event) => event.columns.includes('glow'))).toEqual([true, false]);
    // placeholder 칸은 그대로 읽는다(없는 칸만 뺀다)
    expect(selects[1].columns).toContain('placeholder');
    expect(mocks.db.events.find((event) => event.action === 'insert')!.input).not.toHaveProperty('glow');
  });

  it('retries a missing glow column on insert without re-uploading images', async () => {
    mocks.db.fault = { table: 'photos', action: 'insert', code: 'PGRST204', message: "Could not find the 'glow' column of 'photos' in the schema cache" };
    const { saveAlbumPhoto } = await import('@/lib/album');
    await saveAlbumPhoto({ ...input, id: null });
    const writes = mocks.db.events.filter((event) => event.action === 'insert');
    expect(writes).toHaveLength(2);
    expect(writes[0].input).toHaveProperty('glow', glow);
    expect(writes[1].input).not.toHaveProperty('glow');
    expect(writes[1].input).toHaveProperty('placeholder', images.placeholder);
    expect(mocks.upload).toHaveBeenCalledTimes(3);
  });
});
