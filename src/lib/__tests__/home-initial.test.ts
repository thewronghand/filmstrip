import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getAuthorizedUser: vi.fn(), rpc: vi.fn(), from: vi.fn(), sign: vi.fn(), profile: { data: null as unknown, error: null as unknown }, photos: null as unknown }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/auth', () => ({ getAuthorizedUser: mocks.getAuthorizedUser }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc: mocks.rpc, from: mocks.from }) }));
vi.mock('@aws-sdk/s3-request-presigner', () => ({ getSignedUrl: mocks.sign }));
vi.mock('@/lib/r2.server', () => ({ getR2Client: () => ({}), getR2Bucket: () => 'test-bucket' }));

import { guestAuthMessage, ownsAlbumPage } from '@/lib/home-initial';
import { loadHomeInitial } from '@/lib/home-initial.server';
import { placeholderColumnAvailable } from '@/lib/album-placeholder';
import { publicColumnAvailable } from '@/lib/album-visibility';
import { glowColumnAvailable } from '@/lib/album-glow';

const HOME = { slug: 'home', isHome: true };
const FRIEND = { slug: 'friend_a', isHome: false };
const homeProfile = { slug: 'home', photographer: 'me', is_home: true };
const friendProfile = { slug: 'friend_a', photographer: 'friend', is_home: false };

const validGlow = { v: 1, base: '#aabbcc', blobs: [{ c: '#112233', x: 0.5, y: 0.5, rx: 0.5, ry: 0.42, a: 0 }] };

const user = '11111111-1111-4111-8111-111111111111';
const publicId = '00000000-0000-4000-8000-000000000001';
const publicItem = { id: publicId, updated_at: '2026-11-24T00:00:00Z', taken_on: null, thumbnail_width: 10, thumbnail_height: 10, rendered_width: 20, rendered_height: 20, placeholder: null, glow: null };
const thumbnailKey = (n: number) => `${user}/thumbnail/22222222-2222-4222-8222-${String(n).padStart(12, '0')}.jpg`;
const ownerItem = (n: number, key = thumbnailKey(n)) => ({ id: `photo-${n}`, updated_at: '2026-11-24', original_key: 'o', rendered_key: 'r', thumbnail_key: key, thumbnail_width: 10, thumbnail_height: 10, original_filename: null, placeholder: null, is_public: true, glow: null });

// .select().order().order().range() 체인 — 결과를 그대로 돌려준다
function photosQuery(...results: { data: unknown; error: unknown }[]) {
  let call = 0;
  const range = vi.fn(async () => results[Math.min(call++, results.length - 1)]);
  const chain = { select: vi.fn((columns: string) => { void columns; return chain; }), order: vi.fn(() => chain), range };
  mocks.photos = chain;
  return { chain, range };
}

// profiles는 .select().eq().maybeSingle(), photos는 photosQuery 체인
const profilesChain = { select: vi.fn(() => profilesChain), eq: vi.fn(() => profilesChain), maybeSingle: vi.fn(async () => mocks.profile) };

beforeEach(() => {
  for (const mock of [mocks.getAuthorizedUser, mocks.rpc, mocks.from, mocks.sign]) mock.mockReset();
  mocks.profile = { data: homeProfile, error: null };
  mocks.photos = null;
  mocks.from.mockImplementation((table: string) => table === 'profiles' ? profilesChain : mocks.photos);
  mocks.sign.mockImplementation(async (_client: unknown, command: { input: { Key: string } }) => `https://signed.test/${command.input.Key}`);
});

describe('first screen initial data (server)', () => {
  it('gives the guest the first public page with thumbnail urls from the same RPCs as the public routes', async () => {
    mocks.getAuthorizedUser.mockResolvedValue({ status: 401 });
    mocks.rpc.mockImplementation(async (name: string) => name === 'public_album_page'
      ? { data: [{ ...publicItem, thumbnail_key: 'leak' }], error: null }
      : { data: [{ id: publicId, object_key: thumbnailKey(1) }], error: null });
    const initial = await loadHomeInitial(HOME, null);
    expect(initial).toEqual({ mode: 'guest', page: HOME, authMessage: '', viewer: null, album: { items: [publicItem], urls: { [publicId]: `https://signed.test/${thumbnailKey(1)}` } } });
    expect(mocks.rpc).toHaveBeenCalledWith('public_album_page', { p_slug: 'home', p_offset: 0, p_limit: 30 });
    expect(mocks.rpc).toHaveBeenCalledWith('public_photo_keys', { p_slug: 'home', p_ids: [publicId], p_kind: 'thumbnail' });
    expect(JSON.stringify(initial)).not.toContain('leak');
  });

  it('falls back to browser loading when the guest album or signing fails', async () => {
    mocks.getAuthorizedUser.mockResolvedValue({ status: 401 });
    mocks.rpc.mockResolvedValue({ data: null, error: { code: 'XX000', message: 'down' } });
    expect(await loadHomeInitial(HOME, null)).toEqual({ mode: 'guest', page: HOME, authMessage: '', viewer: null, album: null });
    mocks.rpc.mockImplementation(async (name: string) => name === 'public_album_page' ? { data: [publicItem], error: null } : { data: [{ id: publicId, object_key: thumbnailKey(1) }], error: null });
    mocks.sign.mockRejectedValue(new Error('r2 down'));
    expect(await loadHomeInitial(HOME, null)).toEqual({ mode: 'guest', page: HOME, authMessage: '', viewer: null, album: { items: [publicItem], urls: {} } });
  });

  it('shows the same auth messages the session check used to', async () => {
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    mocks.getAuthorizedUser.mockResolvedValue({ status: 403 });
    expect(await loadHomeInitial(HOME, null)).toMatchObject({ mode: 'guest', authMessage: '허용되지 않은 계정입니다.' });
    mocks.getAuthorizedUser.mockRejectedValue(new Error('auth down'));
    expect(await loadHomeInitial(HOME, null)).toMatchObject({ mode: 'guest', authMessage: '로그인 상태를 확인할 수 없습니다.' });
    expect(guestAuthMessage(401, 'login')).toBe('로그인하지 못했습니다. 다시 시도해 주세요.');
    expect(guestAuthMessage(401, 'forbidden')).toBe('허용되지 않은 계정입니다.');
    expect(guestAuthMessage(401, null)).toBe('');
  });

  it('gives the owner the first page (RLS client) and signs only the owner keys', async () => {
    mocks.getAuthorizedUser.mockResolvedValue({ status: 200, user: { id: user } });
    const foreign = ownerItem(2, '33333333-3333-4333-8333-333333333333/thumbnail/x.jpg');
    const { chain, range } = photosQuery({ data: [ownerItem(1), foreign], error: null });
    const initial = await loadHomeInitial(HOME, null);
    expect(mocks.from).toHaveBeenCalledWith('photos');
    expect(chain.order).toHaveBeenCalledWith('updated_at', { ascending: false });
    expect(range).toHaveBeenCalledWith(0, 29);
    expect(initial).toEqual({ mode: 'owner', page: HOME, photographer: 'me', profileMode: 'film', album: { items: [ownerItem(1), foreign], urls: { [thumbnailKey(1)]: `https://signed.test/${thumbnailKey(1)}` } } });
    expect(mocks.sign).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('falls back to browser loading when the owner query fails', async () => {
    mocks.getAuthorizedUser.mockResolvedValue({ status: 200, user: { id: user } });
    photosQuery({ data: null, error: { code: 'XX000', message: 'down' } });
    expect(await loadHomeInitial(HOME, null)).toEqual({ mode: 'owner', page: HOME, photographer: 'me', profileMode: 'film', album: null });
    expect(mocks.sign).not.toHaveBeenCalled();
  });

  it('handles missing optional columns per request without touching the process-wide flags', async () => {
    mocks.getAuthorizedUser.mockResolvedValue({ status: 200, user: { id: user } });
    const { chain } = photosQuery(
      { data: null, error: { code: '42703', message: 'column photos.glow does not exist' } },
      { data: null, error: { code: '42703', message: 'column photos.placeholder does not exist' } },
      { data: null, error: { code: '42703', message: 'column photos.is_public does not exist' } },
      { data: [ownerItem(1)], error: null },
    );
    const initial = await loadHomeInitial(HOME, null);
    expect(initial).toMatchObject({ mode: 'owner', album: { items: [ownerItem(1)] } });
    const columns = chain.select.mock.calls.map(([value]) => String(value));
    expect(columns[0]).toMatch(/is_public,placeholder,glow$/);
    expect(columns[1]).toMatch(/is_public,placeholder$/);
    expect(columns[2]).toMatch(/,is_public$/);
    expect(columns[3]).not.toMatch(/is_public|placeholder|glow/);
    // 서버에서는 전역 플래그를 끄지 않는다 — 다음 요청은 다시 모든 칸으로 시도
    expect(placeholderColumnAvailable()).toBe(true);
    expect(publicColumnAvailable()).toBe(true);
    expect(glowColumnAvailable()).toBe(true);
    photosQuery({ data: [ownerItem(1)], error: null });
    await loadHomeInitial(HOME, null);
    expect(String(mocks.from.mock.results.at(-1)?.value.select.mock.calls[0][0])).toMatch(/is_public,placeholder,glow$/);
  });

  it('passes only glow values that survive parseGlow (guest RPC and owner query)', async () => {
    mocks.getAuthorizedUser.mockResolvedValue({ status: 401 });
    mocks.rpc.mockImplementation(async (name: string) => name === 'public_album_page'
      ? { data: [{ ...publicItem, glow: validGlow }, { ...publicItem, id: '00000000-0000-4000-8000-000000000002', glow: { v: 1, base: 'red', blobs: [] } }], error: null }
      : { data: [], error: null });
    const guest = await loadHomeInitial(HOME, null);
    expect(guest.album?.items.map((item) => item.glow)).toEqual([validGlow, null]);

    mocks.getAuthorizedUser.mockResolvedValue({ status: 200, user: { id: user } });
    photosQuery({ data: [{ ...ownerItem(1), glow: validGlow }, { ...ownerItem(2), glow: { v: 2 } }], error: null });
    const owner = await loadHomeInitial(HOME, null);
    expect(owner.album?.items.map((item) => item.glow)).toEqual([validGlow, null]);
  });

  it('gives up on the album after the time limit so the first HTML is not held hostage', async () => {
    vi.useFakeTimers();
    try {
      mocks.getAuthorizedUser.mockResolvedValue({ status: 401 });
      mocks.rpc.mockImplementation(() => new Promise(() => {}));
      const guest = loadHomeInitial(HOME, null, 1500);
      await vi.advanceTimersByTimeAsync(1500);
      expect(await guest).toEqual({ mode: 'guest', page: HOME, authMessage: '', viewer: null, album: null });

      mocks.getAuthorizedUser.mockResolvedValue({ status: 200, user: { id: user } });
      photosQuery({ data: [ownerItem(1)], error: null });
      mocks.sign.mockImplementation(() => new Promise(() => {}));
      const owner = loadHomeInitial(HOME, null, 1500);
      await vi.advanceTimersByTimeAsync(1500);
      expect(await owner).toEqual({ mode: 'owner', page: HOME, photographer: 'me', profileMode: 'film', album: null });
    } finally { vi.useRealTimers(); }
  });

  it('opens the owner screen only for the page owner and the guest view for other allowed accounts', async () => {
    mocks.getAuthorizedUser.mockResolvedValue({ status: 200, user: { id: user } });
    mocks.rpc.mockImplementation(async (name: string) => name === 'public_album_page' ? { data: [publicItem], error: null } : { data: [], error: null });
    // 홈 프로필 주인이 친구 페이지를 보면: 친구 공개 사진 + '내 앨범'은 `/`
    mocks.profile = { data: homeProfile, error: null };
    const visiting = await loadHomeInitial(FRIEND, null);
    expect(visiting).toMatchObject({ mode: 'guest', page: FRIEND, authMessage: '', viewer: { myAlbumHref: '/' }, album: { items: [publicItem] } });
    expect(mocks.rpc).toHaveBeenCalledWith('public_album_page', { p_slug: 'friend_a', p_offset: 0, p_limit: 30 });
    // 친구가 자기 페이지: 관리 화면, 촬영자 기본값은 프로필 값
    mocks.profile = { data: friendProfile, error: null };
    photosQuery({ data: [ownerItem(1)], error: null });
    expect(await loadHomeInitial(FRIEND, null)).toMatchObject({ mode: 'owner', page: FRIEND, photographer: 'friend' });
    expect(profilesChain.eq).toHaveBeenCalledWith('user_id', user);
    // 친구가 `/`: 홈 프로필 공개 사진 + '내 앨범'은 자기 링크
    expect(await loadHomeInitial(HOME, null)).toMatchObject({ mode: 'guest', page: HOME, viewer: { myAlbumHref: '/u/friend_a' } });
    // 프로필 없는 허용 계정(또는 읽기 실패): 게스트, '내 앨범' 없음
    mocks.profile = { data: null, error: null };
    expect(await loadHomeInitial(HOME, null)).toMatchObject({ mode: 'guest', viewer: { myAlbumHref: null } });
    mocks.profile = { data: null, error: { code: 'XX000' } };
    expect(await loadHomeInitial(FRIEND, null)).toMatchObject({ mode: 'guest', viewer: { myAlbumHref: null } });
  });

  it('passes the own profile mode to the owner screen, film when missing or unknown', async () => {
    mocks.getAuthorizedUser.mockResolvedValue({ status: 200, user: { id: user } });
    photosQuery({ data: [], error: null });
    mocks.profile = { data: { ...friendProfile, mode: 'digital' }, error: null };
    expect(await loadHomeInitial(FRIEND, null)).toMatchObject({ mode: 'owner', photographer: 'friend', profileMode: 'digital' });
    expect(profilesChain.select).toHaveBeenLastCalledWith('slug, photographer, is_home, mode');
    mocks.profile = { data: { ...friendProfile, mode: 'polaroid' }, error: null };
    expect(await loadHomeInitial(FRIEND, null)).toMatchObject({ mode: 'owner', profileMode: 'film' });
    mocks.profile = { data: { ...homeProfile, mode: 'film' }, error: null };
    expect(await loadHomeInitial(HOME, null)).toMatchObject({ mode: 'owner', profileMode: 'film' });
    // 다른 허용 계정이 남의 페이지를 보면 게스트 화면이라 모드를 넘기지 않는다
    mocks.profile = { data: { ...friendProfile, mode: 'digital' }, error: null };
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    expect(await loadHomeInitial(HOME, null)).not.toHaveProperty('profileMode');
  });

  it('does not query public photos when the home profile is not registered yet', async () => {
    mocks.getAuthorizedUser.mockResolvedValue({ status: 401 });
    expect(await loadHomeInitial({ slug: null, isHome: true }, null)).toEqual({ mode: 'guest', page: { slug: null, isHome: true }, authMessage: '', viewer: null, album: { items: [], urls: {} } });
    expect(mocks.rpc).not.toHaveBeenCalled();
    // 홈 프로필 조회가 실패했으면 빈 앨범이 아니라 null(화면이 오류를 보인다)
    expect(await loadHomeInitial({ slug: null, isHome: true, unavailable: true }, null)).toMatchObject({ mode: 'guest', album: null });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('decides page ownership by slug or by the home flag on `/`', () => {
    const own = { slug: 'friend_a', photographer: '', isHome: false, mode: 'film' as const };
    expect(ownsAlbumPage(own, FRIEND)).toBe(true);
    expect(ownsAlbumPage(own, HOME)).toBe(false);
    expect(ownsAlbumPage(own, { slug: 'other', isHome: false })).toBe(false);
    expect(ownsAlbumPage({ ...own, slug: 'home', isHome: true }, HOME)).toBe(true);
    expect(ownsAlbumPage({ ...own, slug: 'home', isHome: true }, { slug: null, isHome: true })).toBe(true);
    expect(ownsAlbumPage({ ...own, slug: 'home', isHome: true }, FRIEND)).toBe(false);
    expect(ownsAlbumPage(null, HOME)).toBe(false);
  });
});
