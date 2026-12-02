'use client';

import { useMemo } from 'react';
import { CollageGrid } from '@/components/CollageGrid';
import { ALBUM_PAGE_SIZE } from '@/lib/album-gallery';
import { createDemoPhotos } from '@/lib/layouts/demo';

export default function MosaicDemo({ count }: { count: number }) {
  const pages = useMemo(() => {
    const photos = createDemoPhotos(count);
    return Array.from({ length: Math.ceil(photos.length / ALBUM_PAGE_SIZE) }, (_, index) => photos.slice(index * ALBUM_PAGE_SIZE, (index + 1) * ALBUM_PAGE_SIZE));
  }, [count]);
  const byId = useMemo(() => new Map(pages.flat().map((photo) => [photo.id, photo])), [pages]);

  // 칸 크기는 CSS가 정하므로(폭 측정 없음) 비율만 표시한다
  function renderPhoto(id: string) {
    const photo = byId.get(id);
    if (!photo) return null;
    return <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: photo.color, fontWeight: 700, fontSize: 11, lineHeight: 1.1, overflow: 'hidden', whiteSpace: 'nowrap' }}>
      <span>{photo.label}</span>
    </div>;
  }
  return <main style={{ maxWidth: 1800, margin: '0 auto', padding: '30px max(20px, 5.2%)' }}><CollageGrid pages={pages} renderPhoto={renderPhoto} /></main>;
}
