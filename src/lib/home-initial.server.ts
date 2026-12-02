import 'server-only';
import type { AlbumItem } from '@/lib/album-gallery';
import { queryAlbumPageForRequest } from '@/lib/album-query';
import { guestAuthMessage, type GuestInitialAlbum, type HomeInitial, type OwnerInitialAlbum } from '@/lib/home-initial';
import { readPublicAlbumPage, signPublicImageUrls } from '@/lib/public-album.server';
import { ownsStorageKey } from '@/lib/r2-validation';
import { signDownloadUrls } from '@/lib/storage-sign.server';
import { getAuthorizedUser } from '@/lib/supabase/auth';
import { createClient } from '@/lib/supabase/server';

// 첫 화면 서버 렌더용 초기값. 어떤 실패도 화면을 깨지 않게 album: null(브라우저가 다시 받음)이나 빈 urls로 떨어진다.

/**
 * 첫 HTML이 Supabase·R2 응답을 무기한 기다리지 않게 하는 앨범(조회+서명) 시간 제한. 넘으면 album: null로 브라우저가 받는다.
 * 로그인 판정(getAuthorizedUser → auth.getUser)은 이 제한 밖이다: 판정 없이는 소유자/게스트 중 어느 화면을 그릴지 정할 수 없고,
 * proxy가 같은 요청에서 같은 getUser를 이미 기다린 뒤라(여기까지 왔으면 Auth는 응답한 상태) 따로 끊어도 얻는 게 적다.
 */
export const INITIAL_ALBUM_TIMEOUT_MS = 1500;

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ms); });
  try { return await Promise.race([work, timeout]); } finally { clearTimeout(timer); }
}

async function loadGuestAlbum(): Promise<GuestInitialAlbum | null> {
  const page = await readPublicAlbumPage(0);
  if (!page.ok) return null;
  const items = page.value;
  if (!items.length) return { items, urls: {} };
  // 공개 라우트와 같은 함수·같은 만료. 실패하면 서명 없이 넘기고 브라우저가 /api/public/image-urls로 받는다.
  const signed = await signPublicImageUrls([...new Set(items.map((item) => item.id.toLowerCase()))], 'thumbnail');
  return { items, urls: signed.ok ? Object.fromEntries(signed.value.map((entry) => [entry.id, entry.url])) : {} };
}

async function loadOwnerAlbum(userId: string): Promise<OwnerInitialAlbum | null> {
  let items: AlbumItem[];
  try { items = await queryAlbumPageForRequest(await createClient(), 0); } catch { return null; }
  // download-url 라우트와 같은 권한 검사(내 키만)·같은 서명 함수. 남의 키는 서명하지 않고 브라우저 경로에 맡긴다(거기서 403).
  const keys = [...new Set(items.map((item) => item.thumbnail_key))].filter((key) => ownsStorageKey(userId, key));
  let urls: Record<string, string> = {};
  try { if (keys.length) urls = Object.fromEntries((await signDownloadUrls(keys)).map((entry) => [entry.key, entry.url])); } catch { urls = {}; }
  return { items, urls };
}

export async function loadHomeInitial(authError: string | null, albumTimeoutMs = INITIAL_ALBUM_TIMEOUT_MS): Promise<HomeInitial> {
  const guestAlbum = () => withTimeout(loadGuestAlbum(), albumTimeoutMs);
  let auth: Awaited<ReturnType<typeof getAuthorizedUser>>;
  try { auth = await getAuthorizedUser(); } catch {
    return { mode: 'guest', authMessage: guestAuthMessage(500, authError), album: await guestAlbum() };
  }
  if (auth.status === 200) return { mode: 'owner', album: await withTimeout(loadOwnerAlbum(auth.user.id), albumTimeoutMs) };
  return { mode: 'guest', authMessage: guestAuthMessage(auth.status, authError), album: await guestAlbum() };
}
