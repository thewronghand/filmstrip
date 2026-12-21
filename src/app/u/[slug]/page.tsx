import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { HomeClient } from '@/app/HomeClient';
import { ALBUM_VIEW_COOKIE, parseAlbumViewMode } from '@/lib/album-view';
import { loadHomeInitial } from '@/lib/home-initial.server';
import { isProfileSlug } from '@/lib/profile';
import { readPublicProfile } from '@/lib/public-album.server';

// 사람별 앨범(/u/<slug>) — `/`와 같은 화면이고 커버만 없다. 요청마다 렌더한다(page.tsx와 같은 이유).
export const dynamic = 'force-dynamic';

export default async function ProfileAlbum({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ slug }, query, cookieStore] = await Promise.all([params, searchParams, cookies()]);
  // 형식이 틀린 slug는 DB에 묻지 않는다
  if (!isProfileSlug(slug)) notFound();
  const profile = await readPublicProfile(slug);
  if (!profile.ok) throw new Error('앨범을 불러오지 못했습니다.');
  if (!profile.value) notFound();
  // 홈 프로필은 `/`가 정본(커버 포함)
  if (profile.value.isHome) redirect('/');
  const authError = typeof query.auth_error === 'string' ? query.auth_error : null;
  const initial = await loadHomeInitial({ slug: profile.value.slug, isHome: false }, authError);
  // 클라이언트 이동으로 다른 사람 페이지에 와도 화면 상태가 이어지지 않게 slug로 새로 만든다
  return <HomeClient key={profile.value.slug} initial={initial} initialView={parseAlbumViewMode(cookieStore.get(ALBUM_VIEW_COOKIE)?.value)} coverAssets={{}} />;
}
