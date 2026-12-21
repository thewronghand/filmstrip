// @vitest-environment node
// 실제 서버처럼 window·document가 없는 환경에서 첫 HTML을 만든다. 하이드레이션은 jsdom 테스트(GuestAlbum·AlbumGridServerRender)가 이 HTML(__server_html__/, SERVER_HTML_DIR)로 확인한다.
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/browser', () => ({ createClient: () => { throw new Error('서버 렌더는 브라우저 Supabase를 쓰지 않는다'); } }));
import { HomeClient } from '@/app/HomeClient';
import { Providers } from '@/app/providers';
import { guestElement, guestInitial, ownerElement, ownerInitial } from '@/components/__tests__/server-render-fixtures';

const home = { slug: 'home', isHome: true };
const friend = { slug: 'friend_a', isHome: false };

describe('first HTML rendered without a browser', () => {
  it('runs without browser globals', () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
  });

  it('puts the guest grid with CSS coordinates and the thumbnail requests in the first HTML', async () => {
    const html = renderToString(guestElement());
    expect(html).toContain('class="collage-grid"');
    expect(html).toMatch(/class="collage-photo" style="--d-l-a:[^"]*--m-h-c:/);
    expect(html).toContain(`src="${guestInitial.urls[guestInitial.items[0].id]}"`);
    expect(html).not.toContain('visibility:hidden');
    // 격자는 커버 아래라 지연 로딩 — 첫 화면 커버 사진과 다투는 미리 받기 링크를 붙이지 않는다
    expect(html).toContain('loading="lazy"');
    expect(html).not.toContain(`<link rel="preload" as="image" href="${guestInitial.urls[guestInitial.items[0].id]}"`);
    await expect(html).toMatchFileSnapshot('./__server_html__/guest-grid.html');
  });

  it('puts the owner grid, create tile and thumbnail requests in the first HTML', async () => {
    const html = renderToString(ownerElement('grid'));
    expect(html).toContain('aria-label="새로 만들기"');
    expect(html).toContain('src="https://storage.test/1"');
    expect(html).not.toContain('<link rel="preload" as="image" href="https://storage.test/1"');
    expect(html).toMatch(/class="collage-photo" style="--d-l-a:/);
    await expect(html).toMatchFileSnapshot('./__server_html__/owner-grid.html');
  });

  it('draws the list view first when the cookie says so, with the saved date in Korea time', async () => {
    const html = renderToString(ownerElement('list'));
    expect(html).toContain('class="album-list"');
    // 2026-11-23T20:00:00Z = 한국 시간 11월 24일
    expect(html).toContain('2026.11.24');
    expect(html).not.toContain('2026.11.23');
    expect(html).not.toContain('<link rel="preload" as="image" href="https://storage.test/1"');
    await expect(html).toMatchFileSnapshot('./__server_html__/owner-list.html');
  });

  // page.tsx가 실제로 넘기는 진입 컴포넌트 전체(편집기·대화상자 포함)가 브라우저 전역 없이 렌더되는지
  it.each([
    ['owner grid with the first page', { mode: 'owner', page: home, photographer: 'me', profileMode: 'film', album: ownerInitial }, 'grid'],
    ['owner list without a first page (server fallback)', { mode: 'owner', page: home, photographer: '', profileMode: 'film', album: null }, 'list'],
    ['guest with the first page and an auth message', { mode: 'guest', page: home, authMessage: '허용되지 않은 계정입니다.', viewer: null, album: guestInitial }, 'grid'],
    ['guest without a first page (server fallback)', { mode: 'guest', page: home, authMessage: '', viewer: null, album: null }, 'grid'],
  ] as const)('renders HomeClient for %s without throwing', (_label, initial, view) => {
    const html = renderToString(<Providers><HomeClient initial={initial} initialView={view} coverAssets={{}} /></Providers>);
    expect(html).toContain('class="site-header"');
    if (initial.mode === 'owner') expect(html).toContain('로그아웃'); else expect(html).toContain('로그인');
    if (initial.mode === 'guest' && initial.authMessage) expect(html).toContain(initial.authMessage);
    if (initial.album) expect(html).toContain('class="collage-grid"');
    if (view === 'list') expect(html).toContain('class="album-list"');
    // 커버가 등록돼 있으면 서버 HTML에 커버 화면이 먼저 그려진다(로고 서명이 없으면 글자로)
    expect(html).toContain('class="cover-landing"');
    expect(html).toContain('MINOLTA');
  });

  // 사람별 페이지(/u/<slug>)는 커버 없이 바로 격자, 로고는 그 페이지를 가리킨다
  it.each([
    ['owner', { mode: 'owner', page: friend, photographer: 'friend', profileMode: 'digital', album: ownerInitial }],
    ['guest', { mode: 'guest', page: friend, authMessage: '', viewer: null, album: guestInitial }],
    ['another logged-in account', { mode: 'guest', page: friend, authMessage: '', viewer: { myAlbumHref: '/' }, album: guestInitial }],
  ] as const)('renders a profile page for %s without the cover', (label, initial) => {
    const html = renderToString(<Providers><HomeClient initial={initial} initialView="grid" coverAssets={{}} /></Providers>);
    expect(html).not.toContain('class="cover-landing"');
    expect(html).toContain('href="/u/friend_a"');
    expect(html).toContain('class="collage-grid"');
    if (label === 'another logged-in account') { expect(html).toContain('내 앨범'); expect(html).toContain('로그아웃'); }
    else expect(html).not.toContain('내 앨범');
  });
});

