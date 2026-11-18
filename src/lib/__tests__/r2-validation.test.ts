import { describe, expect, it } from 'vitest';
import { imageExtension, isStorageKind, MAX_KEYS, MAX_ORIGINAL_BYTES, MAX_OTHER_BYTES, ownsStorageKey, validKeyList, validUploadSize } from '@/lib/r2-validation';

describe('R2 upload validation', () => {
  it('maps only allowed image types, with GIF reserved for logos', () => {
    expect(imageExtension('original', 'image/jpeg')).toBe('jpg');
    expect(imageExtension('rendered', 'image/png')).toBe('png');
    expect(imageExtension('thumbnail', 'image/webp')).toBe('webp');
    expect(imageExtension('logo', 'image/gif')).toBe('gif');
    expect(imageExtension('original', 'image/gif')).toBeNull();
    expect(imageExtension('logo', 'image/svg+xml')).toBeNull();
    expect(imageExtension('logo', '__proto__')).toBeNull();
    expect(isStorageKind('other')).toBe(false);
  });

  it('accepts positive integer bytes only within the corresponding limit', () => {
    expect(validUploadSize('original', MAX_ORIGINAL_BYTES)).toBe(true);
    expect(validUploadSize('original', MAX_ORIGINAL_BYTES + 1)).toBe(false);
    expect(validUploadSize('logo', MAX_OTHER_BYTES)).toBe(true);
    expect(validUploadSize('thumbnail', MAX_OTHER_BYTES + 1)).toBe(false);
    expect(validUploadSize('rendered', MAX_OTHER_BYTES + 1)).toBe(true);
    expect(validUploadSize('rendered', MAX_ORIGINAL_BYTES + 1)).toBe(false);
    for (const bytes of [0, -1, 1.5, NaN, Infinity, '1']) expect(validUploadSize('original', bytes)).toBe(false);
  });
});

describe('R2 key validation', () => {
  it('restricts keys to the exact user prefix and rejects unsafe paths', () => {
    expect(ownsStorageKey('user-a', 'user-a/original/photo.jpg')).toBe(true);
    for (const key of ['', 'user-b/original/photo.jpg', 'user-ab/original/photo.jpg', 'user-a/', 'user-a/../photo.jpg', 'user-a/a..b', 'user-a/./photo.jpg', 'user-a//photo.jpg', 'user-a/\\other', 'user-a/\nphoto.jpg']) {
      expect(ownsStorageKey('user-a', key)).toBe(false);
    }
  });

  it('limits batches to 100 string keys', () => {
    expect(validKeyList(['user-a/logo/a.png'])).toBe(true);
    expect(validKeyList(Array.from({ length: MAX_KEYS }, () => 'a'))).toBe(true);
    expect(validKeyList([])).toBe(false);
    expect(validKeyList(Array.from({ length: MAX_KEYS + 1 }, () => 'a'))).toBe(false);
    expect(validKeyList(['a', 1])).toBe(false);
  });
});
