// @vitest-environment jsdom
// 서버 HTML은 window가 없는 node 환경(ServerRender.test.tsx)에서 만든 파일 스냅숏을 쓰고, 여기서는 브라우저처럼 하이드레이션만 확인한다.
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/browser', () => ({ createClient: () => { throw new Error('서버가 준 첫 페이지가 있으면 다시 조회하지 않는다'); } }));
import { ownerElement, SERVER_HTML_DIR } from '@/components/__tests__/server-render-fixtures';
import { ALBUM_VIEW_COOKIE } from '@/lib/album-view';

let container: HTMLDivElement;
let root: Root | null;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  fetchMock = vi.fn(async () => new Response('{}', { status: 500 }));
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('CSS', { escape: (value: string) => value, supports: () => false });
  // jsdom에는 matchMedia가 없다(목록 보기의 좁은 화면 판정)
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  container = document.createElement('div');
  document.body.append(container);
  root = null;
  window.localStorage.clear();
  document.cookie = `${ALBUM_VIEW_COOKIE}=; Max-Age=0; Path=/`;
});
afterEach(() => {
  if (root) act(() => root!.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function hydrate(file: string, element: React.ReactElement) {
  container.innerHTML = readFileSync(`${SERVER_HTML_DIR}/${file}`, 'utf8');
  const errors: unknown[] = [];
  // 속성 불일치는 recoverable error가 아니라 console.error 경고로만 나온다 — 둘 다 모은다
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => { errors.push(args.map(String).join(' ')); });
  await act(async () => { root = hydrateRoot(container, element, { onRecoverableError: (error) => errors.push(error) }); });
  for (let i = 0; i < 3; i++) await act(async () => { await Promise.resolve(); });
  return errors;
}

describe('owner album hydrated from the server HTML', () => {
  it('hydrates the grid without mismatch or refetching', async () => {
    expect(await hydrate('owner-grid.html', ownerElement('grid'))).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.querySelectorAll('button.album-view')).toHaveLength(3);
    // 썸네일이 아직 오지 않은 칸은 서버가 그린 로딩 효과를 그대로 유지한다(첫 사진만 번짐 데이터 있음)
    expect(container.querySelectorAll('.photo-glow')).toHaveLength(3);
    expect(container.querySelectorAll('.photo-glow-blob')).toHaveLength(2);
  });

  it('hydrates the list view (saved date in Korea time) without mismatch', async () => {
    expect(await hydrate('owner-list.html', ownerElement('list'))).toEqual([]);
    expect(container.querySelector('.album-list')).not.toBeNull();
  });

  it('moves a legacy localStorage list choice into the cookie once', async () => {
    window.localStorage.setItem('filmstrip.album-view', 'list');
    await hydrate('owner-grid.html', ownerElement('grid'));
    expect(container.querySelector('.album-list')).not.toBeNull();
    expect(document.cookie).toContain(`${ALBUM_VIEW_COOKIE}=list`);
    expect(window.localStorage.getItem('filmstrip.album-view')).toBeNull();
  });
});
