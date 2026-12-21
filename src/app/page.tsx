import { cookies } from 'next/headers';
import { HomeClient } from '@/app/HomeClient';
import { ALBUM_VIEW_COOKIE, parseAlbumViewMode } from '@/lib/album-view';
import { signCoverAssets } from '@/lib/cover-assets.server';
import { loadHomeInitial } from '@/lib/home-initial.server';
import { readPublicProfile } from '@/lib/public-album.server';

// 사용자별 데이터(로그인 여부·내 사진·서명 URL)를 담으므로 요청마다 렌더하고 어떤 캐시에도 남기지 않는다.
// cookies()를 읽는 것만으로 동적 렌더가 되지만, 의도를 분명히 하려고 명시한다.
export const dynamic = 'force-dynamic';

// `/`는 홈 프로필의 앨범(커버 있음). 홈 프로필 조회가 실패해도 주인 판정은 자기 프로필(is_home)로 하므로 관리 화면은 열린다.
export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [params, cookieStore, home] = await Promise.all([searchParams, cookies(), readPublicProfile(null)]);
  const authError = typeof params.auth_error === 'string' ? params.auth_error : null;
  const slug = home.ok && home.value ? home.value.slug : null;
  const [initial, coverAssets] = await Promise.all([loadHomeInitial({ slug, isHome: true, unavailable: !home.ok }, authError), signCoverAssets()]);
  return <HomeClient key={slug ?? 'home'} initial={initial} initialView={parseAlbumViewMode(cookieStore.get(ALBUM_VIEW_COOKIE)?.value)} coverAssets={coverAssets} />;
}
