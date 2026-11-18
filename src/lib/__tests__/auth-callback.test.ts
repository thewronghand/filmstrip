import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ exchange: vi.fn(), getUser: vi.fn(), signOut: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { exchangeCodeForSession: mocks.exchange, getUser: mocks.getUser, signOut: mocks.signOut } }),
}));

import { GET } from '@/app/auth/callback/route';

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
});
