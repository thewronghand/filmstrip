import { describe, expect, it } from 'vitest';
import { editorBatchSnapshot, editorSnapshot, hasUnsavedEdits, isAlbumPhotoCurrent, markAlbumPhotoSaved, savedBatchSnapshot, type AlbumTrackedPhoto } from '@/lib/album-gallery';
import { deriveSlots } from '@/lib/slots';

const inputs = { date: '2026-11-23', cameraId: 'none', filmId: 'none', iso: '', aperture: '', shutter: '', photographer: '', overrides: {} };
const slots = deriveSlots(inputs);

describe('batch unsaved changes', () => {
  it('tracks the full ordered list while remaining compatible with single-photo snapshots', () => {
    const a = new Blob(['a']); const b = new Blob(['b']); const c = new Blob(['c']);
    const saved = editorBatchSnapshot([a, b], inputs, slots);
    expect(hasUnsavedEdits(editorBatchSnapshot([a, b], inputs, slots), saved)).toBe(false);
    expect(hasUnsavedEdits(editorBatchSnapshot([a, c], inputs, slots), saved)).toBe(true);
    expect(hasUnsavedEdits(editorBatchSnapshot([a], inputs, slots), saved)).toBe(true);
    expect(hasUnsavedEdits(editorBatchSnapshot([b, a], inputs, slots), saved)).toBe(true);
    expect(hasUnsavedEdits(editorBatchSnapshot([a], inputs, slots), editorSnapshot(a, inputs, slots))).toBe(false);
  });

  it('records saved album ids and clears the batch dirty state only after every photo is saved', () => {
    const a = new Blob(['a']); const b = new Blob(['b']);
    let photos: AlbumTrackedPhoto[] = [{ id: 'a', original: a, albumId: null }, { id: 'b', original: b, albumId: null }];
    photos = markAlbumPhotoSaved(photos, 'a', 'album-a', editorSnapshot(a, inputs, slots));
    expect(photos[0].albumId).toBe('album-a');
    expect(isAlbumPhotoCurrent(photos[0], inputs, slots)).toBe(true);
    expect(isAlbumPhotoCurrent(photos[1], inputs, slots)).toBe(false);
    expect(savedBatchSnapshot(photos, inputs, slots)).toBeNull();
    photos = markAlbumPhotoSaved(photos, 'b', 'album-b', editorSnapshot(b, inputs, slots));
    const saved = savedBatchSnapshot(photos, inputs, slots);
    expect(saved).not.toBeNull();
    expect(hasUnsavedEdits(editorBatchSnapshot([a, b], inputs, slots), saved)).toBe(false);
    const changedInputs = { ...inputs, iso: '800' };
    expect(isAlbumPhotoCurrent(photos[0], changedInputs, deriveSlots(changedInputs))).toBe(false);
    expect(hasUnsavedEdits(editorBatchSnapshot([a, b], changedInputs, deriveSlots(changedInputs)), saved)).toBe(true);
  });

  it('treats missing and classic layouts alike, but detects a changed layout even when rendered slots match', () => {
    const original = new Blob(['a']);
    const saved = editorSnapshot(original, inputs, slots);
    const classic = { ...inputs, overrides: { layout: 'classic' as const } };
    const film = { ...inputs, overrides: { layout: 'film' as const } };
    expect(hasUnsavedEdits(editorSnapshot(original, classic, slots), saved)).toBe(false);
    expect(hasUnsavedEdits(editorSnapshot(original, inputs, slots), editorSnapshot(original, classic, slots))).toBe(false);
    expect(hasUnsavedEdits(editorSnapshot(original, film, slots), saved)).toBe(true);
  });
});
