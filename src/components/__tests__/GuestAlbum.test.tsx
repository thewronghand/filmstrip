// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/browser', () => ({ createClient: () => { throw new Error('게스트 화면은 Supabase를 직접 쓰지 않는다'); } }));
import { GuestAlbum } from '@/components/GuestAlbum';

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
async function render() {
  await act(async () => { root.render(<GuestAlbum onSignIn={() => {}} authMessage="" />); });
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
    expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual(['/api/public/album?offset=0']);
  });
});
