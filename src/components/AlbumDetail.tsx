'use client';

import { Banner } from '@astryxdesign/core/Banner';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Switch } from '@astryxdesign/core/Switch';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ActionButton } from '@/components/ActionButton';
import { FittedPhotoGlow } from '@/components/PhotoGlow';
import { albumPhotoLabel, type AlbumItem } from '@/lib/album-gallery';
import { publicColumnAvailable } from '@/lib/album-visibility';
import { describeError } from '@/lib/errors';
import { singleExportButtons, type AlbumExportIntent, type ExportPlatform } from '@/lib/export-platform';
import { afterDecode, imageLoadHandlers } from '@/lib/image-settle';
import { requestDisplayUrl } from '@/lib/storage';

interface Props {
  item: AlbumItem;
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

export function AlbumDetail({ item, disabled, error, transfer, platform, fileShare, onClose, onEdit, onExport, onDelete, onInsta, onPublicChange }: Props) {
  const [renderedUrl, setRenderedUrl] = useState('');
  // 완성본 걷힘: 대기(효과) → 걷히는 중 → 효과 제거. cached면 효과 없이 바로
  const [loaded, setLoaded] = useState<false | 'fade' | 'cached'>(false);
  const [glowGone, setGlowGone] = useState(false);
  const glowFaded = useCallback(() => setGlowGone(true), []);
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

  return <Dialog className="album-detail" isOpen onOpenChange={(open) => { if (!open) onClose(); }} width="min(1200px, 100dvw)" maxHeight="96dvh" style={{ width: 'min(1200px, var(--album-detail-width))', maxWidth: '100dvw', height: '92dvh' }} purpose="info">
    <DialogHeader title={label} onOpenChange={(open) => { if (!open) onClose(); }} />
    {(error || publicError || imageError) && <div role="status" aria-live="polite"><Banner status="error" title={error || publicError || imageError} container="section" /></div>}
    <div className="album-detail-image">
      {loaded !== 'cached' && !glowGone && <FittedPhotoGlow id={item.id} glow={item.glow} placeholder={item.placeholder} width={item.thumbnail_width} height={item.thumbnail_height} fading={loaded === 'fade'} onFaded={glowFaded} failed={Boolean(imageError)} />}
      {renderedUrl && <img src={renderedUrl} className={`album-detail-rendered${loaded ? '' : ' album-detail-pending'}${loaded === 'cached' ? ' album-detail-instant' : ''}`} alt={loaded ? `앨범 사진: ${label}` : ''} aria-hidden={loaded ? undefined : true} {...imageLoadHandlers((image, cached) => { if (cached) setLoaded('cached'); else afterDecode(image, () => setLoaded('fade')); }, () => setImageError('완성본을 불러오지 못했습니다.'))} />}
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
