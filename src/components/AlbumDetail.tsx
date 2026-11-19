'use client';

import { Banner } from '@astryxdesign/core/Banner';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { useEffect, useState, type ReactNode } from 'react';
import { ActionButton } from '@/components/ActionButton';
import { albumPhotoLabel, type AlbumItem } from '@/lib/album-gallery';
import { requestDownloadUrls } from '@/lib/storage';

interface Props {
  item: AlbumItem;
  thumbnailUrl?: string;
  disabled: boolean;
  error: string;
  transfer: ReactNode;
  onClose: () => void;
  onEdit: () => void;
  onExport: () => void;
  onDelete: () => void;
}

export function AlbumDetail({ item, thumbnailUrl, disabled, error, transfer, onClose, onEdit, onExport, onDelete }: Props) {
  const [renderedUrl, setRenderedUrl] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [loadedThumbnail, setLoadedThumbnail] = useState('');
  const [imageError, setImageError] = useState('');
  const label = albumPhotoLabel(item);

  useEffect(() => {
    let cancelled = false;
    requestDownloadUrls([item.rendered_key]).then(({ urls }) => {
      const url = urls.find((entry) => entry.key === item.rendered_key)?.url;
      if (!url) throw new Error('이미지 주소가 없습니다.');
      if (!cancelled) setRenderedUrl(url);
    }).catch(() => { if (!cancelled) setImageError('완성본을 불러오지 못했습니다.'); });
    return () => { cancelled = true; };
  }, [item.rendered_key]);

  return <Dialog className="album-detail" isOpen onOpenChange={(open) => { if (!open) onClose(); }} width="min(1200px, 100dvw)" maxHeight="96dvh" style={{ width: 'min(1200px, var(--album-detail-width))', maxWidth: '100dvw', height: '92dvh' }} purpose="info">
    <DialogHeader title={label} onOpenChange={(open) => { if (!open) onClose(); }} />
    {(error || imageError) && <div role="status" aria-live="polite"><Banner status="error" title={error || imageError} container="section" /></div>}
    <div className="album-detail-image">
      {!loaded && (!thumbnailUrl || loadedThumbnail !== thumbnailUrl) && <div className="album-detail-skeleton"><Skeleton width="100%" height="100%" /></div>}
      {thumbnailUrl && !loaded && <img src={thumbnailUrl} className={loadedThumbnail === thumbnailUrl ? '' : 'album-detail-pending'} alt={loadedThumbnail === thumbnailUrl ? `앨범 사진: ${label}` : ''} onLoad={() => setLoadedThumbnail(thumbnailUrl)} />}
      {renderedUrl && <img src={renderedUrl} className={loaded ? '' : 'album-detail-pending'} alt={loaded ? `앨범 사진: ${label}` : ''} aria-hidden={loaded ? undefined : true} onLoad={() => setLoaded(true)} onError={() => setImageError('완성본을 불러오지 못했습니다.')} />}
    </div>
    {transfer}
    <div className="album-detail-actions">
      <ActionButton label="편집" variant="primary" isDisabled={disabled} onClick={onEdit} />
      <ActionButton label="내보내기" isDisabled={disabled} onClick={onExport} />
      <ActionButton label="삭제" isDisabled={disabled} onClick={onDelete} />
    </div>
  </Dialog>;
}
