// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/browser', () => ({ createClient: () => { throw new Error('게스트 화면은 Supabase를 직접 쓰지 않는다'); } }));
import { GuestAlbum } from '@/components/GuestAlbum';
import { guestElement, guestInitial, SERVER_HTML_DIR } from '@/components/__tests__/server-render-fixtures';

const photo = (n: number) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, updated_at: '2026-11-24T00:00:00Z', taken_on: n === 1 ? '2026-10-01' : null,
  thumbnail_width: 300, thumbnail_height: 200, rendered_width: 3000, rendered_height: 2000, placeholder: null,
});
let container: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;

function respond(items: ReturnType<typeof photo>[]) {
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('/api/public/album')) return new Response(JSON.stringify({ items }));
    if (url === '/api/public/image-urls') {
      const { ids } = JSON.parse(String(init?.body)) as { ids: string[] };
      return new Response(JSON.stringify({ urls: ids.map((id) => ({ id, url: `https://storage.test/${id}` })) }));
    }
    return new Response('not found', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
}
async function render(props: Partial<Parameters<typeof GuestAlbum>[0]> = {}) {
  await act(async () => { root.render(<GuestAlbum slug="friend_a" onSignIn={() => {}} authMessage="" {...props} />); });
  // 목록 → 썸네일 주소 요청이 끝날 때까지 기다린다
  for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve(); });
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  // 실제 브라우저처럼 observe 직후 한 번 측정 콜백을 부른다
  vi.stubGlobal('ResizeObserver', class { constructor(private callback: () => void) {} observe() { this.callback(); } disconnect() {} unobserve() {} });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('guest album', () => {
  it('uses only the public routes and shows no management controls', async () => {
    respond([photo(1), photo(2)]);
    await render();
    const urls = fetchMock.mock.calls.map(([input]) => String(input));
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.every((url) => url.startsWith('/api/public/'))).toBe(true);
    const views = [...container.querySelectorAll('button.album-view')].map((button) => button.getAttribute('aria-label'));
    expect(views).toEqual(['앨범 사진 보기: 2026-10-01', '앨범 사진 보기: 2026-11-24']);
    const labels = [...container.querySelectorAll('button, a')].map((element) => `${element.getAttribute('aria-label') ?? ''} ${element.textContent ?? ''}`).join('|');
    for (const forbidden of ['편집', '삭제', '내보내기', '프리셋', '새로 만들기', '저장', '로그아웃']) expect(labels).not.toContain(forbidden);
    expect(labels).toContain('로그인');
    expect(container.querySelector('.album-create')).toBeNull();
    expect(container.textContent).not.toContain('공개된 사진이 없습니다.');
  });

  it('shows the empty message when no photo is public', async () => {
    respond([]);
    await render();
    expect(container.textContent).toContain('공개된 사진이 없습니다.');
    expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual(['/api/public/album?slug=friend_a&offset=0']);
  });

  it('asks for the page owner\'s photos by slug in both public routes', async () => {
    respond([photo(1)]);
    await render();
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/public/album?slug=friend_a&offset=0');
    const body = JSON.parse(String(fetchMock.mock.calls.find(([input]) => String(input) === '/api/public/image-urls')?.[1]?.body)) as { slug: string };
    expect(body.slug).toBe('friend_a');
  });

  it('shows a logged-in viewer of another page a link to their own album and sign-out instead of sign-in', async () => {
    respond([]);
    await render({ viewer: { myAlbumHref: '/u/me' }, onSignOut: () => {} });
    const link = [...container.querySelectorAll('a')].find((element) => element.textContent?.includes('내 앨범'));
    expect(link?.getAttribute('href')).toBe('/u/me');
    const labels = [...container.querySelectorAll('button, a')].map((element) => element.textContent ?? '').join('|');
    expect(labels).toContain('로그아웃');
    expect(labels).not.toContain('로그인');
    for (const forbidden of ['편집', '삭제', '프리셋', '새로 만들기']) expect(labels).not.toContain(forbidden);
  });

  it('hides the own-album link when the viewer has no profile', async () => {
    respond([]);
    await render({ viewer: { myAlbumHref: null }, onSignOut: () => {} });
    expect(container.textContent).not.toContain('내 앨범');
    expect(container.textContent).toContain('로그아웃');
  });

  it('fetches nothing and shows an empty album when the home profile is not registered', async () => {
    respond([photo(1)]);
    await render({ slug: null, initial: { items: [], urls: {} } });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain('공개된 사진이 없습니다.');
  });

  it('shows the load error instead of an empty album when the home profile lookup failed', async () => {
    respond([photo(1)]);
    await render({ slug: null, initial: null });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain('앨범을 불러오지 못했습니다.');
    expect(container.textContent).not.toContain('공개된 사진이 없습니다.');
  });
});

describe('guest album rendered by the server', () => {
  const signed = (id: string) => `https://storage.test/${id}`;

  it('hydrates the node-rendered HTML without mismatch or refetching, and shows thumbnails that loaded before hydration', async () => {
    respond([]);
    act(() => root.unmount());
    // 서버 HTML은 window가 없는 node 환경(ServerRender.test.tsx)에서 만든 파일 스냅숏
    container.innerHTML = readFileSync(`${SERVER_HTML_DIR}/guest-grid.html`, 'utf8');
    // 하이드레이션 전에 이미 받아진 썸네일(React가 load 이벤트를 놓친다)
    for (const image of container.querySelectorAll<HTMLImageElement>('img.album-image-pending')) {
      Object.defineProperty(image, 'complete', { value: true });
      Object.defineProperty(image, 'naturalWidth', { value: 300 });
    }
    const errors: unknown[] = [];
    // 속성 불일치는 recoverable error가 아니라 console.error 경고로만 나온다 — 둘 다 모은다
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => { errors.push(args.map(String).join(' ')); });
    await act(async () => { root = hydrateRoot(container, guestElement(), { onRecoverableError: (error) => errors.push(error) }); });
    for (let i = 0; i < 3; i++) await act(async () => { await Promise.resolve(); });
    expect(errors).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.querySelectorAll('img.album-image')).toHaveLength(2);
    expect(container.querySelectorAll('img.album-image-pending')).toHaveLength(0);
    // 하이드레이션 전에 받아진 썸네일은 로딩 효과·걷힘 없이 바로(번쩍임 방지)
    expect(container.querySelectorAll('.photo-glow')).toHaveLength(0);
    expect(container.querySelectorAll('img.album-image-no-transition')).toHaveLength(2);
  });

  it('keeps the server-rendered glow (same blob styles) while thumbnails are still loading', async () => {
    respond([]);
    act(() => root.unmount());
    const html = readFileSync(`${SERVER_HTML_DIR}/guest-grid.html`, 'utf8');
    container.innerHTML = html;
    const errors: unknown[] = [];
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => { errors.push(args.map(String).join(' ')); });
    await act(async () => { root = hydrateRoot(container, guestElement(), { onRecoverableError: (error) => errors.push(error) }); });
    expect(errors).toEqual([]);
    expect(container.querySelectorAll('.photo-glow')).toHaveLength(2);
    // 번짐 스타일(id 고정 난수)이 서버 HTML 그대로다
    const blobs = [...container.querySelectorAll('.photo-glow-blob')].map((blob) => blob.getAttribute('style'));
    expect(blobs).toHaveLength(2);
    for (const style of blobs) expect(html).toContain(`style="${style}"`);
  });

  it('requests only the thumbnails the server could not sign', async () => {
    respond([]);
    const first = guestInitial.items[0].id;
    await act(async () => { root.render(<GuestAlbum slug="home" onSignIn={() => {}} authMessage="" initial={{ items: guestInitial.items, urls: { [first]: signed(first) } }} />); });
    for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve(); });
    expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual(['/api/public/image-urls']);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ slug: 'home', ids: [guestInitial.items[1].id], kind: 'thumbnail' });
  });
});
