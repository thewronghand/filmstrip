'use client';

import { Banner } from '@astryxdesign/core/Banner';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Switch } from '@astryxdesign/core/Switch';
import { useEffect, useState, type ReactNode } from 'react';
import { ActionButton } from '@/components/ActionButton';
import { albumPhotoLabel, type AlbumItem } from '@/lib/album-gallery';
import { publicColumnAvailable } from '@/lib/album-visibility';
import { describeError } from '@/lib/errors';
import { singleExportButtons, type AlbumExportIntent, type ExportPlatform } from '@/lib/export-platform';
import { requestDisplayUrl } from '@/lib/storage';

interface Props {
  item: AlbumItem;
  thumbnailUrl?: string;
  disabled: boolean;
  error: string;
  transfer: ReactNode;
  onClose: () => void;
  onEdit: () => void;
  platform: ExportPlatform;
  /** 파일 공유 지원 여부(Android '공유' 버튼 표시) */
  fileShare: boolean;
  /** Android는 '저장'(save)·'공유'(share)를 나누고, 그 밖에는 '내보내기' 하나(share — 데스크톱은 다운로드) */
  onExport: (intent: AlbumExportIntent) => void;
  onDelete: () => void;
  /** 인스타용 여백 내보내기 편집기를 연다 */
  onInsta: () => void;
  /** 공개 여부를 즉시 저장한다. 실패하면 거부된 Promise를 돌려준다. */
  onPublicChange: (isPublic: boolean) => Promise<void>;
}

export function AlbumDetail({ item, thumbnailUrl, disabled, error, transfer, platform, fileShare, onClose, onEdit, onExport, onDelete, onInsta, onPublicChange }: Props) {
  const [renderedUrl, setRenderedUrl] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [loadedThumbnail, setLoadedThumbnail] = useState('');
  const [showThumbnail, setShowThumbnail] = useState(true);
  const [imageError, setImageError] = useState('');
  // 바꾸는 중에는 낙관적으로 보여 주고, 실패하면 원래 값으로 되돌린다
  const [pendingPublic, setPendingPublic] = useState<boolean | null>(null);
  const [publicError, setPublicError] = useState('');
  const isPublic = pendingPublic ?? item.is_public;
  const label = albumPhotoLabel(item);
  const exportButtons = singleExportButtons(platform, fileShare);

  useEffect(() => {
    let cancelled = false;
    requestDisplayUrl(item.rendered_key).then((url) => {
      if (!cancelled) setRenderedUrl(url);
    }).catch(() => { if (!cancelled) setImageError('완성본을 불러오지 못했습니다.'); });
    return () => { cancelled = true; };
  }, [item.rendered_key]);

  async function changePublic(value: boolean) {
    if (pendingPublic !== null) return;
    setPendingPublic(value); setPublicError('');
    try { await onPublicChange(value); }
    catch (failure) { setPublicError(describeError(failure, '공개 설정을 바꾸지 못했습니다.')); }
    finally { setPendingPublic(null); }
  }

  useEffect(() => {
    if (!loaded) return;
    const timer = window.setTimeout(() => setShowThumbnail(false), 1000);
    return () => window.clearTimeout(timer);
  }, [loaded]);

  return <Dialog className="album-detail" isOpen onOpenChange={(open) => { if (!open) onClose(); }} width="min(1200px, 100dvw)" maxHeight="96dvh" style={{ width: 'min(1200px, var(--album-detail-width))', maxWidth: '100dvw', height: '92dvh' }} purpose="info">
    <DialogHeader title={label} onOpenChange={(open) => { if (!open) onClose(); }} />
    {(error || publicError || imageError) && <div role="status" aria-live="polite"><Banner status="error" title={error || publicError || imageError} container="section" /></div>}
    <div className="album-detail-image">
      {!loaded && (!thumbnailUrl || loadedThumbnail !== thumbnailUrl) && <div className="album-detail-skeleton"><Skeleton width="100%" height="100%" /></div>}
      {thumbnailUrl && showThumbnail && <img src={thumbnailUrl} className={`album-detail-thumbnail${loadedThumbnail === thumbnailUrl ? '' : ' album-detail-pending'}`} alt="" aria-hidden="true" onLoad={() => setLoadedThumbnail(thumbnailUrl)} />}
      {renderedUrl && <img src={renderedUrl} className={`album-detail-rendered${loaded ? '' : ' album-detail-pending'}`} alt={loaded ? `앨범 사진: ${label}` : ''} aria-hidden={loaded ? undefined : true} onLoad={() => { setLoaded(true); if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setShowThumbnail(false); }} onTransitionEnd={(event) => { if (loaded && event.target === event.currentTarget && event.propertyName === 'opacity') setShowThumbnail(false); }} onError={() => setImageError('완성본을 불러오지 못했습니다.')} />}
    </div>
    {transfer}
    <div className="album-detail-actions">
      {publicColumnAvailable() && <span className="album-detail-public"><Switch label="공개" value={isPublic} isLoading={pendingPublic !== null} isDisabled={disabled || pendingPublic !== null} onChange={(value) => { void changePublic(value); }} /></span>}
      <ActionButton label="편집" variant="primary" isDisabled={disabled} onClick={onEdit} />
      {exportButtons ? exportButtons.map((intent) => <ActionButton key={intent} label={intent === 'save' ? '저장' : '공유'} isDisabled={disabled} onClick={() => onExport(intent)} />)
        : <ActionButton label="내보내기" isDisabled={disabled} onClick={() => onExport('share')} />}
      <ActionButton label="인스타용" isDisabled={disabled} onClick={onInsta} />
      <ActionButton label="삭제" isDisabled={disabled} onClick={onDelete} />
    </div>
  </Dialog>;
}
