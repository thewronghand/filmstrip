import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudTestDb } from '@/lib/__tests__/cloud-test-db';
import type { AlbumInputs, RenderedAlbumImages } from '@/lib/album';

const mocks = vi.hoisted(() => ({ db: null as unknown as CloudTestDb, upload: vi.fn(), remove: vi.fn() }));
vi.mock('@/lib/supabase/browser', () => ({ createClient: () => mocks.db }));
vi.mock('@/lib/storage-objects', () => ({ uploadObject: mocks.upload, deleteObjectBatches: mocks.remove, downloadObjects: vi.fn() }));

const item = { id: 'photo', updated_at: '2026-11-23', original_key: 'original/old', rendered_key: 'rendered/old', thumbnail_key: 'thumbnail/old', thumbnail_width: 1200, thumbnail_height: 800, original_filename: 'photo.jpg' };
const inputs: AlbumInputs = { date: '', cameraId: 'none', filmId: 'none', iso: '', aperture: '', shutter: '', photographer: '', overrides: {} };
const images: RenderedAlbumImages = { rendered: new Blob(['r']), renderedWidth: 600, renderedHeight: 400, thumbnail: new Blob(['t']), thumbnailWidth: 600, thumbnailHeight: 400, placeholder: null };
const input = { original: new Blob(['original'], { type: 'image/jpeg' }), originalWidth: 600, originalHeight: 400, images, inputs };
const missing = { table: 'photos' as const, code: '42703', message: 'column photos.is_public does not exist' };

beforeEach(() => {
  vi.resetModules();
  mocks.db = new CloudTestDb();
  mocks.upload.mockReset().mockImplementation(async (kind: string) => `${kind}/new`);
  mocks.remove.mockReset().mockResolvedValue(undefined);
});

describe('is_public column compatibility', () => {
  it('reads and writes is_public when the column exists', async () => {
    mocks.db.rows.photos.push({ ...item, is_public: false });
    const { readAlbumPage, updateAlbumPhotoPublic } = await import('@/lib/album-gallery');
    const { saveAlbumPhoto } = await import('@/lib/album');
    expect((await readAlbumPage(0))[0].is_public).toBe(false);
    await saveAlbumPhoto({ ...input, id: item.id, isPublic: true });
    expect(mocks.db.events.find((event) => event.action === 'update')!.input).toHaveProperty('is_public', true);
    await updateAlbumPhotoPublic(item.id, false);
    expect(mocks.db.events.at(-1)!.input).toEqual({ is_public: false });
  });

  it('reads without the missing column, treats photos as public and stops writing it', async () => {
    mocks.db.rows.photos.push({ ...item });
    mocks.db.fault = { ...missing, action: 'select' };
    const { readAlbumPage, readAlbumItem, updateAlbumPhotoPublic } = await import('@/lib/album-gallery');
    const { publicColumnAvailable } = await import('@/lib/album-visibility');
    const { saveAlbumPhoto } = await import('@/lib/album');
    expect((await readAlbumPage(0))[0].is_public).toBe(true);
    expect((await readAlbumItem(item.id)).is_public).toBe(true);
    expect(publicColumnAvailable()).toBe(false);
    const selects = mocks.db.events.filter((event) => event.action === 'select');
    expect(selects.map((event) => event.columns.includes('is_public'))).toEqual([true, false, false]);
    // 칸이 없으면 '공개' 체크박스가 숨겨져 SavePopover는 공개(true)로 넘긴다 — 칸 없이 저장된다
    await saveAlbumPhoto({ ...input, id: null, isPublic: true });
    expect(mocks.db.events.find((event) => event.action === 'insert')!.input).not.toHaveProperty('is_public');
    await expect(updateAlbumPhotoPublic(item.id, false)).rejects.toThrow('공개 설정');
  });

  it.each(['insert', 'update'] as const)('retries a missing column on %s without re-uploading images', async (action) => {
    if (action === 'update') mocks.db.rows.photos.push({ ...item });
    mocks.db.fault = { table: 'photos', action, code: 'PGRST204', message: "Could not find the 'is_public' column of 'photos' in the schema cache" };
    const { saveAlbumPhoto } = await import('@/lib/album');
    await saveAlbumPhoto({ ...input, id: action === 'update' ? item.id : null, isPublic: false });
    const writes = mocks.db.events.filter((event) => event.action === action);
    expect(writes).toHaveLength(2);
    expect(writes[0].input).toHaveProperty('is_public', false);
    expect(writes[1].input).not.toHaveProperty('is_public');
    expect(writes[1].input).toHaveProperty('placeholder');
    expect(mocks.upload).toHaveBeenCalledTimes(action === 'insert' ? 3 : 2);
  });
});
