'use client';

import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Spinner } from '@astryxdesign/core/Spinner';
import { useState } from 'react';

export interface AlbumPlaceholder { url?: string; width: number; height: number; loaded?: boolean }

export function AlbumLoadingPreview({ placeholder, onLoaded }: { placeholder: AlbumPlaceholder; onLoaded?: (url: string) => void }) {
  const [loadedUrl, setLoadedUrl] = useState(placeholder.loaded ? placeholder.url ?? '' : '');
  const loaded = Boolean(placeholder.url && (placeholder.loaded || loadedUrl === placeholder.url));
  return <div className="editor-album-placeholder" style={{ width: `min(100%, calc(var(--preview-max-height, 700px) * ${placeholder.width / placeholder.height}))`, aspectRatio: `${placeholder.width} / ${placeholder.height}` }}>
    {!loaded && <div className="album-detail-skeleton"><Skeleton width="100%" height="100%" /></div>}
    {placeholder.url && <img src={placeholder.url} alt="" aria-hidden="true" className={loaded ? '' : 'album-detail-pending'} onLoad={() => { if (placeholder.url) { setLoadedUrl(placeholder.url); onLoaded?.(placeholder.url); } }} />}
    <div className="editor-album-progress"><Spinner size="sm" label="사진 불러오는 중..." /></div>
  </div>;
}
