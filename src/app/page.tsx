import { cookies } from 'next/headers';
import { HomeClient } from '@/app/HomeClient';
import { ALBUM_VIEW_COOKIE, parseAlbumViewMode } from '@/lib/album-view';
import { signCoverAssets } from '@/lib/cover-assets.server';
import { loadHomeInitial } from '@/lib/home-initial.server';

// 사용자별 데이터(로그인 여부·내 사진·서명 URL)를 담으므로 요청마다 렌더하고 어떤 캐시에도 남기지 않는다.
// cookies()를 읽는 것만으로 동적 렌더가 되지만, 의도를 분명히 하려고 명시한다.
export const dynamic = 'force-dynamic';

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [params, cookieStore] = await Promise.all([searchParams, cookies()]);
  const authError = typeof params.auth_error === 'string' ? params.auth_error : null;
  const [initial, coverAssets] = await Promise.all([loadHomeInitial(authError), signCoverAssets()]);
  return <HomeClient initial={initial} initialView={parseAlbumViewMode(cookieStore.get(ALBUM_VIEW_COOKIE)?.value)} coverAssets={coverAssets} />;
}
