'use client';

import { PhotoGlow } from '@/components/PhotoGlow';
import type { Glow } from '@/lib/glow';

// 편집기에서 앨범 사진을 여는 동안의 대기 화면 — 사진 비율 자리에 로딩 효과(색 번짐). 원본 미리보기가 그려지면 부모가 뺀다.
export interface AlbumPlaceholder { id: string; width: number; height: number; glow?: Glow | null; placeholder?: string | null }

export function AlbumLoadingPreview({ placeholder }: { placeholder: AlbumPlaceholder }) {
  return <div className="editor-album-placeholder" style={{ width: `min(100%, calc(var(--preview-max-height, 700px) * ${placeholder.width / placeholder.height}))`, aspectRatio: `${placeholder.width} / ${placeholder.height}` }}>
    <PhotoGlow id={placeholder.id} glow={placeholder.glow} placeholder={placeholder.placeholder} width={placeholder.width} height={placeholder.height} />
  </div>;
}
