import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ exchange: vi.fn(), getUser: vi.fn(), signOut: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { exchangeCodeForSession: mocks.exchange, getUser: mocks.getUser, signOut: mocks.signOut } }),
}));

import { GET } from '@/app/auth/callback/route';
import { safeNextPath } from '@/lib/profile';

function withNext(url: string, next: string): NextRequest {
  const request = new NextRequest(url);
  request.cookies.set('filmstrip_next', next);
  return request;
}

beforeEach(() => {
  vi.stubEnv('ALLOWED_EMAIL', 'owner@example.com');
  mocks.exchange.mockReset().mockResolvedValue({ error: null });
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { email: 'OWNER@example.com', email_confirmed_at: '2026-11-18T00:00:00Z', app_metadata: { provider: 'google' } } }, error: null });
  mocks.signOut.mockReset().mockResolvedValue({ error: null });
});
afterEach(() => vi.unstubAllEnvs());

describe('OAuth callback', () => {
  it('exchanges the code and redirects the allowed account to the editor', async () => {
    const response = await GET(new NextRequest('http://localhost:3417/auth/callback?code=example'));
    expect(mocks.exchange).toHaveBeenCalledWith('example');
    expect(response.headers.get('location')).toBe('http://localhost:3417/');
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  it('signs out an unapproved account and redirects with the login error', async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { email: 'other@example.com' } }, error: null });
    const response = await GET(new NextRequest('http://localhost:3417/auth/callback?code=example'));
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(response.headers.get('location')).toBe('http://localhost:3417/?auth_error=forbidden');
  });

  it('returns to login if the code is missing or cannot be exchanged', async () => {
    const missing = await GET(new NextRequest('http://localhost:3417/auth/callback'));
    expect(missing.headers.get('location')).toBe('http://localhost:3417/?auth_error=login');
    mocks.exchange.mockResolvedValue({ error: new Error('invalid code') });
    const invalid = await GET(new NextRequest('http://localhost:3417/auth/callback?code=invalid'));
    expect(invalid.headers.get('location')).toBe('http://localhost:3417/?auth_error=login');
    expect(mocks.getUser).not.toHaveBeenCalled();
  });

  it('returns to the page the login started from (cookie), with errors on that page, and clears the cookie', async () => {
    const ok = await GET(withNext('http://localhost:3417/auth/callback?code=example', '/u/iluye_at'));
    expect(ok.headers.get('location')).toBe('http://localhost:3417/u/iluye_at');
    const cleared = ok.cookies.get('filmstrip_next');
    expect(cleared?.value).toBe('');
    expect(cleared?.maxAge).toBe(0);
    mocks.getUser.mockResolvedValue({ data: { user: { email: 'other@example.com' } }, error: null });
    const forbidden = await GET(withNext('http://localhost:3417/auth/callback?code=example', '/u/friend-a'));
    expect(forbidden.headers.get('location')).toBe('http://localhost:3417/u/friend-a?auth_error=forbidden');
    const missing = await GET(withNext('http://localhost:3417/auth/callback', '/u/friend-a'));
    expect(missing.headers.get('location')).toBe('http://localhost:3417/u/friend-a?auth_error=login');
    expect(missing.cookies.get('filmstrip_next')?.maxAge).toBe(0);
  });

  it('ignores a next query parameter and never redirects off the album pages', async () => {
    const query = await GET(new NextRequest('http://localhost:3417/auth/callback?code=example&next=%2Fu%2Filuye_at'));
    expect(query.headers.get('location')).toBe('http://localhost:3417/');
    for (const next of ['//evil.example', 'https://evil.example/', '/\\evil.example', '/api/storage/delete', '/u/../api', '/u/a.b', '/u/friend/x', '/?x=1', 'u/friend', '']) {
      const response = await GET(withNext('http://localhost:3417/auth/callback?code=example', next));
      expect(response.headers.get('location')).toBe('http://localhost:3417/');
    }
  });
});

describe('login return path', () => {
  it('accepts only `/` and `/u/<slug>`', () => {
    expect(safeNextPath('/')).toBe('/');
    expect(safeNextPath('/u/iluye_at')).toBe('/u/iluye_at');
    expect(safeNextPath('/u/friend-a')).toBe('/u/friend-a');
    for (const value of [null, undefined, '', '//evil.example', '/\\evil', '\\evil', 'https://evil.example', '/u/', '/u/a', '/u/A', '/u/a.b', '/u/_ab', '/u/ab/', '/u/ab?x', '/u/ab#x', `/u/${'a'.repeat(31)}`, '/api']) {
      expect(safeNextPath(value)).toBe('/');
    }
  });
});
