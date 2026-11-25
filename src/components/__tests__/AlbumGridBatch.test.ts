import { describe, expect, it } from 'vitest';
import { albumSaveChange, expiredShareNotice, reduceOrderedAlbumPages } from '@/components/AlbumGrid';
import { initialAlbumPages, type AlbumItem } from '@/lib/album-gallery';

const item = (id: string): AlbumItem => ({ id, updated_at: '2026-11-23', original_key: `original/${id}`, rendered_key: `rendered/${id}`, thumbnail_key: `thumbnail/${id}`, thumbnail_width: 100, thumbnail_height: 100, original_filename: `${id}.jpg`, placeholder: null, is_public: true });

describe('album batch notifications', () => {
  it('emits one change per completed upload and retains selection order after a partial retry', () => {
    const photos = ['a', 'b', 'c'].map((id) => ({ id }));
    const saved = new Map<string, { id: string }>();
    const notifications = [];
    let state = reduceOrderedAlbumPages(initialAlbumPages, { type: 'loaded', items: [item('older')] });
    for (const [index, id] of ['a', 'c', 'b'].entries()) {
      const change = albumSaveChange(photos, saved, id, id, 'insert', index + 1);
      notifications.push(change);
      saved.set(id, { id });
      state = reduceOrderedAlbumPages(state, { type: 'ordered-save', item: item(id), change });
    }
    expect(notifications.map((change) => change.id)).toEqual(['a', 'c', 'b']);
    expect(state.pages[0].items.map((photo) => photo.id)).toEqual(['a', 'b', 'c', 'older']);
    expect(state.offset).toBe(4);
  });
  it('keeps overwrite in place', () => {
    const state = reduceOrderedAlbumPages(initialAlbumPages, { type: 'loaded', items: [item('a'), item('b')] });
    const change = albumSaveChange([{ id: 'b' }], new Map(), 'b', 'b', 'update', 1);
    const updated = reduceOrderedAlbumPages(state, { type: 'ordered-save', item: { ...item('b'), thumbnail_key: 'new-thumb' }, change });
    expect(updated.pages[0].items.map((photo) => photo.id)).toEqual(['a', 'b']);
    expect(updated.pages[0].items[1].thumbnail_key).toBe('new-thumb');
  });
});

describe('album share expiry', () => {
  it('reports the remaining photos only when later chunks were waiting', () => {
    expect(expiredShareNotice(10, 15)).toBe('남은 25장 공유가 취소됐습니다.');
    expect(expiredShareNotice(10, 0)).toBeNull();
    expect(expiredShareNotice(1, 0)).toBeNull();
  });
});
