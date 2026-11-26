import { describe, expect, it } from 'vitest';
import { editorBatchSnapshot, editorSnapshot, hasUnsavedEdits, isAlbumPhotoCurrent, markAlbumPhotoSaved, openedAlbumState, savedBatchSnapshot, withPhotoTransform, type AlbumTrackedPhoto } from '@/lib/album-gallery';
import { changePhotoTransform, rotateRight } from '@/lib/transform';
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
  it('compares the design snapshot, so an edited design under the same ID is an unsaved edit', async () => {
    const { BUILTIN_STRIP_DESIGNS } = await import('@/lib/strip-design');
    const original = new Blob(['a']);
    const mine = { ...BUILTIN_STRIP_DESIGNS.classic, id: 'mine', name: '내 디자인' };
    const withMine = { ...inputs, overrides: { design: mine, designId: 'mine' } };
    const saved = editorSnapshot(original, withMine, slots);
    // 구버전 layout(classic)과 내용이 같은 스냅숏이어도 고른 디자인이 다르면 변경
    expect(hasUnsavedEdits(editorSnapshot(original, inputs, slots), saved)).toBe(true);
    expect(hasUnsavedEdits(editorSnapshot(original, JSON.parse(JSON.stringify(withMine)), slots), saved)).toBe(false);
    expect(hasUnsavedEdits(editorSnapshot(original, { ...inputs, overrides: { design: { ...mine, logos: [] }, designId: 'mine' } }, slots), saved)).toBe(true);
    expect(hasUnsavedEdits(editorSnapshot(original, { ...withMine, overrides: { ...withMine.overrides, logo2: { kind: 'none' as const } } }, slots), saved)).toBe(true);
  });
  it('normalizes a legacy layout into a design snapshot when saving or opening', async () => {
    const { normalizeSlotOverrides } = await import('@/lib/album');
    const { BUILTIN_STRIP_DESIGNS } = await import('@/lib/strip-design');
    expect(normalizeSlotOverrides({ layout: 'film', topLeft: 'x' })).toEqual({ topLeft: 'x', design: BUILTIN_STRIP_DESIGNS.film, designId: 'film' });
    expect(normalizeSlotOverrides(JSON.parse('{"design":{"id":"broken"},"layout":"camera"}'))).toEqual({ design: BUILTIN_STRIP_DESIGNS.camera, designId: 'camera' });
  });
});

describe('per-photo transform as an unsaved edit', () => {
  const turned = { rotate: 90, flipX: false } as const;
  it('marks a batch dirty when one photo turns, and clean when it turns back', () => {
    const a = new Blob(['a']); const b = new Blob(['b']);
    const saved = editorBatchSnapshot([a, b], inputs, slots);
    expect(hasUnsavedEdits(editorBatchSnapshot([a, b], inputs, slots, [undefined, { rotate: 0, flipX: false }]), saved)).toBe(false);
    expect(hasUnsavedEdits(editorBatchSnapshot([a, b], inputs, slots, [undefined, turned]), saved)).toBe(true);
    expect(hasUnsavedEdits(editorBatchSnapshot([a, b], inputs, slots, [undefined, turned]), editorBatchSnapshot([a, b], inputs, slots, [undefined, turned]))).toBe(false);
    expect(hasUnsavedEdits(editorBatchSnapshot([a], inputs, slots, [{ rotate: 0, flipX: true }]), editorSnapshot(a, inputs, slots))).toBe(true);
  });

  it('compares an album photo with the transform it was saved with', () => {
    const a = new Blob(['a']);
    let photos: AlbumTrackedPhoto[] = [{ id: 'a', original: a, albumId: null, transform: turned }];
    photos = markAlbumPhotoSaved(photos, 'a', 'album-a', editorSnapshot(a, withPhotoTransform(inputs, turned), slots));
    expect(isAlbumPhotoCurrent(photos[0], inputs, slots)).toBe(true);
    expect(savedBatchSnapshot(photos, inputs, slots)).not.toBeNull();
    expect(isAlbumPhotoCurrent({ ...photos[0], transform: { rotate: 180, flipX: false } }, inputs, slots)).toBe(false);
    expect(isAlbumPhotoCurrent({ ...photos[0], transform: undefined }, inputs, slots)).toBe(false);
  });

  it('keeps the transform key out of shared inputs for the default', () => {
    expect(withPhotoTransform(inputs, { rotate: 0, flipX: false }).overrides).toEqual({});
    expect(withPhotoTransform({ ...inputs, overrides: { transform: turned } }, undefined).overrides).toEqual({});
    expect(withPhotoTransform(inputs, turned).overrides).toEqual({ transform: turned });
  });
});

describe('editor transform state', () => {
  it('turns only the selected photo of a batch', () => {
    const a = new Blob(['a']); const b = new Blob(['b']); const c = new Blob(['c']);
    const photos: AlbumTrackedPhoto[] = [{ id: '1', original: a, albumId: null }, { id: '2', original: b, albumId: null }, { id: '3', original: c, albumId: null }];
    const saved = editorBatchSnapshot([a, b, c], inputs, slots, photos.map((photo) => photo.transform));
    const turned = changePhotoTransform(photos, '2', rotateRight);
    expect(turned.map((photo) => photo.transform)).toEqual([undefined, { rotate: 90, flipX: false }, undefined]);
    expect(photos[1].transform).toBeUndefined();
    expect(hasUnsavedEdits(editorBatchSnapshot([a, b, c], inputs, slots, turned.map((photo) => photo.transform)), saved)).toBe(true);
    const back = changePhotoTransform(changePhotoTransform(changePhotoTransform(turned, '2', rotateRight), '2', rotateRight), '2', rotateRight);
    expect(hasUnsavedEdits(editorBatchSnapshot([a, b, c], inputs, slots, back.map((photo) => photo.transform)), saved)).toBe(false);
  });

  it.each([undefined, { rotate: 270 as const, flipX: true }])('reopens an album photo (%o) without unsaved edits', (transform) => {
    const original = new Blob(['a']);
    const loaded = { ...inputs, overrides: transform ? { layout: 'film' as const, transform } : { layout: 'film' as const } };
    const opened = openedAlbumState(original, loaded, slots);
    expect(opened.transform).toEqual(transform ?? { rotate: 0, flipX: false });
    expect(opened.commonInputs.overrides).toEqual({ layout: 'film' });
    const photos: AlbumTrackedPhoto[] = [{ id: 'p', original, albumId: 'album', transform: opened.transform, albumSavedSnapshot: opened.albumSavedSnapshot }];
    // 편집기는 공통 입력(변환 없음) + 장별 변환으로 현재 스냅숏을 만든다
    expect(hasUnsavedEdits(editorBatchSnapshot([original], opened.commonInputs, slots, photos.map((photo) => photo.transform)), opened.savedSnapshot)).toBe(false);
    expect(isAlbumPhotoCurrent(photos[0], opened.commonInputs, slots)).toBe(true);
    const turned = changePhotoTransform(photos, 'p', rotateRight);
    expect(hasUnsavedEdits(editorBatchSnapshot([original], opened.commonInputs, slots, turned.map((photo) => photo.transform)), opened.savedSnapshot)).toBe(true);
    expect(isAlbumPhotoCurrent(turned[0], opened.commonInputs, slots)).toBe(false);
  });
});

describe('exposure spec overrides', () => {
  it('stores only a non-default choice and reads old or invalid data as both on', async () => {
    const { normalizeSlotOverrides } = await import('@/lib/album');
    expect(normalizeSlotOverrides({ exposureSpec: { aperture: true, shutter: true } })).not.toHaveProperty('exposureSpec');
    expect(normalizeSlotOverrides({ exposureSpec: { aperture: false, shutter: true } }).exposureSpec).toEqual({ aperture: false, shutter: true });
    expect(normalizeSlotOverrides({})).not.toHaveProperty('exposureSpec');
    expect(normalizeSlotOverrides(JSON.parse('{"exposureSpec":{"aperture":"no","shutter":false}}'))).not.toHaveProperty('exposureSpec');
    expect(normalizeSlotOverrides(null)).not.toHaveProperty('exposureSpec');
  });
  it('marks a spec choice change as an unsaved edit and keeps it in the common inputs of an opened photo', () => {
    const original = new Blob(['o']);
    const changed = { ...inputs, overrides: { exposureSpec: { aperture: false, shutter: true } } };
    const saved = editorSnapshot(original, inputs, slots);
    expect(hasUnsavedEdits(editorSnapshot(original, changed, slots), saved)).toBe(true);
    expect(hasUnsavedEdits(editorSnapshot(original, { ...inputs, overrides: { exposureSpec: { aperture: true, shutter: true } } }, slots), saved)).toBe(false);
    const opened = openedAlbumState(original, changed, slots);
    expect(opened.commonInputs.overrides.exposureSpec).toEqual({ aperture: false, shutter: true });
    const photo: AlbumTrackedPhoto = { id: 'a', original, albumId: 'album-a', albumSavedSnapshot: opened.albumSavedSnapshot };
    expect(isAlbumPhotoCurrent(photo, opened.commonInputs, slots)).toBe(true);
    expect(isAlbumPhotoCurrent(photo, inputs, slots)).toBe(false);
  });
});

