'use client';

import { useMemo } from 'react';
import { CollageGrid } from '@/components/CollageGrid';
import { ALBUM_PAGE_SIZE } from '@/lib/album-gallery';
import { createDemoPhotos } from '@/lib/layouts/demo';
import type { LayoutBox } from '@/lib/layouts/types';

export default function MosaicDemo({ count }: { count: number }) {
  const pages = useMemo(() => {
    const photos = createDemoPhotos(count);
    return Array.from({ length: Math.ceil(photos.length / ALBUM_PAGE_SIZE) }, (_, index) => photos.slice(index * ALBUM_PAGE_SIZE, (index + 1) * ALBUM_PAGE_SIZE));
  }, [count]);
  const byId = useMemo(() => new Map(pages.flat().map((photo) => [photo.id, photo])), [pages]);

  function renderPhoto(id: string, box: LayoutBox) {
    const photo = byId.get(id);
    if (!photo) return null;
    const size = `${Math.round(box.width)}×${Math.round(box.height)}px`;
    const detailFont = Math.min(10, Math.max(5, box.width / (size.length * 0.65)));
    return <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: photo.color, flexDirection: 'column', gap: 3, fontWeight: 700, fontSize: Math.min(12, Math.max(7, box.width / 4)), lineHeight: 1.1, overflow: 'hidden', whiteSpace: 'nowrap' }}>
      <span>{photo.label}</span><span style={{ fontWeight: 400, fontSize: detailFont }}>{size}</span>
    </div>;
  }
  return <main style={{ maxWidth: 1800, margin: '0 auto', padding: '30px max(20px, 5.2%)' }}><CollageGrid pages={pages} renderPhoto={renderPhoto} /></main>;
}
