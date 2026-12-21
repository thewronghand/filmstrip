import { parseGlow } from '@/lib/glow';
import { PUBLIC_ALBUM_PAGE_SIZE, type PublicAlbumItem, type PublicImageKind } from '@/lib/public-album';

// 게스트 화면은 이 두 공개 라우트만 쓴다(Supabase 직접 조회·소유자 스토리지 라우트 금지).
export { PUBLIC_ALBUM_PAGE_SIZE };

export async function fetchPublicAlbumPage(slug: string, offset: number): Promise<PublicAlbumItem[]> {
  const response = await fetch(`/api/public/album?${new URLSearchParams({ slug, offset: String(offset) })}`, { cache: 'no-store' });
  if (!response.ok) throw new Error('앨범을 불러오지 못했습니다.');
  const { items } = await response.json() as { items: (Omit<PublicAlbumItem, 'glow'> & { glow?: unknown })[] };
  // 응답의 glow도 검사한 값만 쓴다
  return items.map((item) => ({ ...item, glow: parseGlow(item.glow) }));
}

export async function requestPublicImageUrls(slug: string, ids: string[], kind: PublicImageKind): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 100) {
    const response = await fetch('/api/public/image-urls', { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify({ slug, ids: ids.slice(i, i + 100), kind }) });
    if (!response.ok) throw new Error('앨범 이미지를 불러오지 못했습니다.');
    const result = await response.json() as { urls: { id: string; url: string }[] };
    for (const entry of result.urls) urls.set(entry.id, entry.url);
  }
  return urls;
}
