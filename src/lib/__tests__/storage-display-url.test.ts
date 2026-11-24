import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearDisplayUrls, requestDisplayUrl } from '@/lib/storage';

function mockFetch() {
  let count = 0;
  const fetchMock = vi.fn(async (_path: string, init?: RequestInit) => {
    count += 1;
    const { keys } = JSON.parse(String(init?.body)) as { keys: string[] };
    return new Response(JSON.stringify({ urls: keys.map((key) => ({ key, url: `https://r2.test/${key}?sig=${count}` })), expiresIn: 3600 }));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => { clearDisplayUrls(); vi.unstubAllGlobals(); });

describe('requestDisplayUrl', () => {
  it('같은 키는 만료 전까지 같은 서명 URL을 재사용한다', async () => {
    const fetchMock = mockFetch();
    let now = 0;
    const first = await requestDisplayUrl('u/rendered/a.jpg', () => now);
    now = 50 * 60 * 1000;
    const second = await requestDisplayUrl('u/rendered/a.jpg', () => now);
    expect(second).toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('만료 5분 전부터는 새로 서명받고, 다른 키는 따로 받는다', async () => {
    const fetchMock = mockFetch();
    let now = 0;
    const first = await requestDisplayUrl('u/rendered/a.jpg', () => now);
    now = 55 * 60 * 1000 + 1;
    const renewed = await requestDisplayUrl('u/rendered/a.jpg', () => now);
    expect(renewed).not.toBe(first);
    await requestDisplayUrl('u/rendered/b.jpg', () => now);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
