'use client';

import { Thumbnail } from '@astryxdesign/core/Thumbnail';
import { useEffect, useState } from 'react';
import type { StoredLogo } from '@/lib/models';

interface Props { logo?: StoredLogo; className?: string }

export function LogoThumbnail({ logo, className }: Props) {
  const [resource, setResource] = useState<{ blob: Blob; url: string } | null>(null);
  useEffect(() => {
    if (!logo) return;
    const blob = logo.blob;
    const url = URL.createObjectURL(blob);
    const timer = window.setTimeout(() => setResource({ blob, url }), 0);
    return () => { window.clearTimeout(timer); URL.revokeObjectURL(url); };
  }, [logo]);
  const src = logo && resource?.blob === logo.blob ? resource.url : undefined;
  return <Thumbnail src={src} alt="" aria-hidden="true" className={`logo-thumbnail ${className ?? ''}`} />;
}
