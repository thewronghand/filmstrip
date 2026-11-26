import { describe, expect, it } from 'vitest';
import { parseBackup, serializeBackup } from '@/lib/backup';
import type { PresetData } from '@/lib/models';
import { BUILTIN_STRIP_DESIGNS, type StripDesign } from '@/lib/strip-design';

const data: PresetData = {
  cameras: [{ id: 'camera', brand: 'Brand', model: 'Model', lens: '', logoId: 'logo' }],
  films: [{ id: 'film', brand: 'Film', name: '200', iso: 200 }],
  logos: [{ id: 'logo', title: 'File:Example.png', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Example.png', blob: new Blob([new Uint8Array([137, 80, 78, 71, 0, 255])], { type: 'image/png' }) }],
};

describe('backup JSON', () => {
  it('round-trips presets, logo bytes, MIME type and source', async () => {
    const restored = parseBackup(await serializeBackup(data));
    expect(restored.cameras).toEqual(data.cameras);
    expect(restored.films).toEqual(data.films);
    expect(restored.logos[0].sourceUrl).toBe(data.logos[0].sourceUrl);
    expect(restored.logos[0].blob.type).toBe('image/png');
    expect(new Uint8Array(await restored.logos[0].blob.arrayBuffer())).toEqual(new Uint8Array(await data.logos[0].blob.arrayBuffer()));
  });
  it('rejects invalid JSON, missing logos, duplicate IDs, bad ISO, and unsafe logo data', async () => {
    const json = { version: 1, cameras: data.cameras, films: data.films, logos: [{ id: 'logo', title: 'File:Example.png', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Example.png', dataUrl: 'data:image/png;base64,iVBORwD/' }] };
    expect(() => parseBackup('{')).toThrow();
    expect(() => parseBackup(JSON.stringify({ ...json, logos: [] }))).toThrow();
    expect(() => parseBackup(JSON.stringify({ ...json, cameras: [...json.cameras, json.cameras[0]] }))).toThrow();
    expect(() => parseBackup(JSON.stringify({ ...json, films: [{ ...json.films[0], iso: 0 }] }))).toThrow();
    expect(() => parseBackup(JSON.stringify({ ...json, logos: [{ ...json.logos[0], dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }] }))).toThrow();
  });
  it('drops unknown preset and logo properties during restore', async () => {
    const json: unknown = JSON.parse(await serializeBackup(data));
    const object = json as { version: number; cameras: Record<string, unknown>[]; films: Record<string, unknown>[]; logos: Record<string, unknown>[] };
    object.cameras[0].unexpected = 'camera';
    object.films[0].unexpected = 'film';
    object.logos[0].unexpected = 'logo';
    const restored = parseBackup(JSON.stringify(object));
    expect(restored.cameras[0]).not.toHaveProperty('unexpected');
    expect(restored.films[0]).not.toHaveProperty('unexpected');
    expect(restored.logos[0]).not.toHaveProperty('unexpected');
  });

});

describe('backup camera exposure', () => {
  const exposure = { id: 'auto', brand: 'Kyocera', model: 'Samurai', lens: '', autoExposure: true, apertureSpec: 'F3.5', shutterSpec: '1/60–1/500s' };
  it('round-trips the camera exposure fields', async () => {
    const restored = parseBackup(await serializeBackup({ ...data, cameras: [...data.cameras, exposure] }));
    expect(restored.cameras[1]).toEqual(exposure);
  });
  it('reads an old backup without the keys and wrong types as off and empty', () => {
    const base = { version: 1, films: [], logos: [] };
    const old = parseBackup(JSON.stringify({ ...base, cameras: [{ id: 'c', brand: 'B', model: 'M', lens: '' }] }));
    expect(old.cameras[0]).toEqual({ id: 'c', brand: 'B', model: 'M', lens: '' });
    const wrong = parseBackup(JSON.stringify({ ...base, cameras: [{ id: 'c', brand: 'B', model: 'M', lens: '', autoExposure: 'yes', apertureSpec: 5, shutterSpec: null }] }));
    expect(wrong.cameras[0]).toEqual({ id: 'c', brand: 'B', model: 'M', lens: '' });
  });
});

describe('backup strip designs', () => {
  const design: StripDesign = { ...BUILTIN_STRIP_DESIGNS.camera, id: 'mine', name: '내 디자인', logos: [{ source: 'camera', priority: 1 }, { source: 'film-first', priority: 3 }] };
  it('round-trips my designs', async () => {
    const restored = parseBackup(await serializeBackup({ ...data, designs: [design] }));
    expect(restored.designs).toEqual([design]);
  });
  it('restores an old backup without designs and leaves the key out', async () => {
    const restored = parseBackup(await serializeBackup(data));
    expect(restored).not.toHaveProperty('designs');
    expect(JSON.parse(await serializeBackup(data))).not.toHaveProperty('designs');
  });
  it('rejects broken, built-in, or duplicate designs', async () => {
    const json = JSON.parse(await serializeBackup({ ...data, designs: [design] }));
    expect(() => parseBackup(JSON.stringify({ ...json, designs: [{ ...design, logos: [{ source: 'lens', priority: 1 }] }] }))).toThrow();
    expect(() => parseBackup(JSON.stringify({ ...json, designs: [{ ...design, id: 'classic' }] }))).toThrow();
    expect(() => parseBackup(JSON.stringify({ ...json, designs: [design, design] }))).toThrow();
    expect(() => parseBackup(JSON.stringify({ ...json, designs: 'x' }))).toThrow();
  });
});
