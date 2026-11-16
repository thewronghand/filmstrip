import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { SEED_CAMERAS } from '@/lib/models';

describe('preset storage', () => {
  it('seeds only on first creation and replaces all stores together', async () => {
    const dbModule = await import('@/lib/db');
    const initial = await dbModule.readPresets();
    expect(initial.cameras).toHaveLength(4);
    expect(initial.cameras).toEqual(expect.arrayContaining(SEED_CAMERAS));
    expect(initial.films).toEqual([]);
    await dbModule.deletePreset('cameras', SEED_CAMERAS[0].id);
    const db = await dbModule.getDatabase();
    db.close();
    vi.resetModules();
    const reopened = await import('@/lib/db');
    expect((await reopened.readPresets()).cameras.some((camera) => camera.id === SEED_CAMERAS[0].id)).toBe(false);
    const replacement = {
      cameras: [],
      films: [{ id: 'film', brand: 'Kodak', name: 'Gold 200', iso: 200, logoId: 'logo' }],
      logos: [{ id: 'logo', title: 'File:Example.png', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Example.png', blob: new Blob(['image'], { type: 'image/png' }) }],
    };
    await reopened.replacePresets(replacement);
    const after = await reopened.readPresets();
    expect(after.cameras).toEqual([]);
    expect(after.films).toEqual(replacement.films);
    expect(await after.logos[0].blob.text()).toBe('image');
    await expect(reopened.savePreset('cameras', { id: 'bad', brand: 'Brand', model: 'Model', lens: '', logoId: 'missing' })).rejects.toThrow();
    expect((await reopened.readPresets()).cameras.some((camera) => camera.id === 'bad')).toBe(false);
    const shared = { id: 'shared', title: 'File:shared.png', sourceUrl: 'https://commons.wikimedia.org/wiki/File:shared.png', blob: new Blob(['shared'], { type: 'image/png' }) };
    await reopened.savePreset('cameras', { id: 'c1', brand: 'Brand', model: 'Model', lens: '', logoId: shared.id }, shared);
    await reopened.savePreset('films', { id: 'f1', brand: 'Brand', name: 'Film', iso: 200, logoId: shared.id });
    await reopened.deletePreset('cameras', 'c1');
    expect((await reopened.readPresets()).logos.some((logo) => logo.id === shared.id)).toBe(true);
    await reopened.savePreset('films', { id: 'f1', brand: 'Brand', name: 'Film', iso: 200 });
    expect((await reopened.readPresets()).logos.some((logo) => logo.id === shared.id)).toBe(false);
    (await reopened.getDatabase()).close();
  });
});
