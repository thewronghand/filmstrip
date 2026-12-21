import { describe, expect, it } from 'vitest';
import { isMissingFunction, isPublicObjectKey, parsePublicIds, parsePublicImageRequest, parsePublicOffset, publicPhotoLabel } from '@/lib/public-album';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const user = '11111111-1111-4111-8111-111111111111';

describe('public album validation', () => {
  it('parses only non-negative integer offsets', () => {
    expect(parsePublicOffset(null)).toBe(0);
    expect(parsePublicOffset('30')).toBe(30);
    for (const value of ['-1', '1.5', 'abc', '1e3', '9999999999']) expect(parsePublicOffset(value)).toBeNull();
  });

  it('accepts 1 to 100 uuids and rejects other shapes', () => {
    expect(parsePublicIds([id(1), id(1).toUpperCase(), id(2)])).toEqual([id(1), id(2)]);
    expect(parsePublicIds(Array.from({ length: 100 }, (_, n) => id(n)))).toHaveLength(100);
    expect(parsePublicIds(Array.from({ length: 101 }, (_, n) => id(n)))).toBeNull();
    for (const value of [[], [id(1), 'photo'], [1], 'x', null, [`${id(1)}'`]]) expect(parsePublicIds(value)).toBeNull();
  });

  it('allows only thumbnail and rendered kinds', () => {
    expect(parsePublicImageRequest({ slug: 'home', ids: [id(1)], kind: 'thumbnail' })).toEqual({ slug: 'home', ids: [id(1)], kind: 'thumbnail' });
    expect(parsePublicImageRequest({ slug: 'home', ids: [id(1)], kind: 'rendered' })).toEqual({ slug: 'home', ids: [id(1)], kind: 'rendered' });
    for (const kind of ['original', 'logo', '', undefined]) expect(parsePublicImageRequest({ slug: 'home', ids: [id(1)], kind })).toBeNull();
    expect(parsePublicImageRequest([id(1)])).toBeNull();
  });

  it('requires a well-formed slug', () => {
    expect(parsePublicImageRequest({ slug: 'iluye_at', ids: [id(1)], kind: 'thumbnail' })).toMatchObject({ slug: 'iluye_at' });
    for (const slug of [undefined, '', 'a', 'Home', 'a.b', '-ab', '_ab', '../x', 'a/b', 'a'.repeat(31), 1]) {
      expect(parsePublicImageRequest({ slug, ids: [id(1)], kind: 'thumbnail' })).toBeNull();
    }
  });

  it('signs only upload-shaped keys of the requested kind', () => {
    expect(isPublicObjectKey(`${user}/thumbnail/${id(3)}.jpg`, 'thumbnail')).toBe(true);
    expect(isPublicObjectKey(`${user}/rendered/${id(3)}.jpg`, 'rendered')).toBe(true);
    for (const key of [`${user}/original/${id(3)}.jpg`, `${user}/rendered/${id(3)}.jpg`, `${user}/logo/${id(3)}.png`, `${user}/thumbnail/../original/${id(3)}.jpg`, `thumbnail/${id(3)}.jpg`, '', null]) {
      expect(isPublicObjectKey(key, 'thumbnail')).toBe(false);
    }
  });

  it('detects a missing database function and labels without file names', () => {
    expect(isMissingFunction({ code: '42883' })).toBe(true);
    expect(isMissingFunction({ code: 'PGRST202' })).toBe(true);
    expect(isMissingFunction({ code: '42501' })).toBe(false);
    expect(publicPhotoLabel({ id: id(1), taken_on: null, updated_at: '2026-11-24T01:02:03Z' })).toBe('2026-11-24');
    expect(publicPhotoLabel({ id: id(1), taken_on: '2026-10-01', updated_at: '2026-11-24T01:02:03Z' })).toBe('2026-10-01');
  });
});
