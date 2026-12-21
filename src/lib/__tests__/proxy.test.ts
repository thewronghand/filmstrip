import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  user: null as { id: string; email: string; email_confirmed_at?: string; app_metadata?: { provider: string } } | null,
  refresh: false,
  signOut: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@supabase/ssr', () => ({
  createServerClient: (_url: string, _key: string, options: { cookies: { setAll: (cookies: { name: string; value: string; options: { path: string; maxAge?: number } }[], headers: Record<string, string>) => void } }) => ({
    auth: {
      getUser: async () => {
        if (state.refresh) options.cookies.setAll([{ name: 'sb-test-auth-token', value: 'refreshed', options: { path: '/' } }], { 'Cache-Control': 'private, no-store' });
        return { data: { user: state.user } };
      },
      signOut: async () => {
        state.signOut();
        options.cookies.setAll([{ name: 'sb-test-auth-token', value: '', options: { path: '/', maxAge: 0 } }], {});
      },
    },
  }),
}));

import { proxy } from '@/proxy';

beforeEach(() => {
  vi.stubEnv('ALLOWED_EMAIL', 'owner@example.com');
  state.user = null;
  state.refresh = false;
  state.signOut.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe('session refresh proxy', () => {
  it('updates the request and response cookies when a session refreshes', async () => {
    state.refresh = true;
    state.user = { id: 'user-a', email: 'owner@example.com', email_confirmed_at: '2026-11-18T00:00:00Z', app_metadata: { provider: 'google' } };
    const request = new NextRequest('http://localhost:3417/');
    const response = await proxy(request);
    expect(request.cookies.get('sb-test-auth-token')?.value).toBe('refreshed');
    expect(response.cookies.get('sb-test-auth-token')?.value).toBe('refreshed');
    expect(response.headers.get('x-middleware-request-cookie')).toContain('sb-test-auth-token=refreshed');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('clears an unapproved session and retains the cookie on redirect', async () => {
    state.refresh = true;
    state.user = { id: 'user-b', email: 'other@example.com' };
    const response = await proxy(new NextRequest('http://localhost:3417/'));
    expect(state.signOut).toHaveBeenCalledOnce();
    expect(response.headers.get('location')).toBe('http://localhost:3417/?auth_error=forbidden');
    expect(response.cookies.get('sb-test-auth-token')?.value).toBe('');
    expect(response.cookies.get('sb-test-auth-token')?.maxAge).toBe(0);
  });

  it('also clears an unapproved session on profile pages and returns to the same page', async () => {
    state.user = { id: 'user-b', email: 'other@example.com' };
    const response = await proxy(new NextRequest('http://localhost:3417/u/iluye_at'));
    expect(state.signOut).toHaveBeenCalledOnce();
    expect(response.headers.get('location')).toBe('http://localhost:3417/u/iluye_at?auth_error=forbidden');
  });

  it('lets every listed account through', async () => {
    vi.stubEnv('ALLOWED_EMAILS', 'owner@example.com, Friend@Example.com');
    state.user = { id: 'user-f', email: 'friend@example.com', email_confirmed_at: '2026-12-21T00:00:00Z', app_metadata: { provider: 'google' } };
    const response = await proxy(new NextRequest('http://localhost:3417/u/friend-a'));
    expect(response.headers.get('location')).toBeNull();
    expect(state.signOut).not.toHaveBeenCalled();
  });

  it('leaves API authorization to the handler so it can report 403', async () => {
    state.user = { id: 'user-b', email: 'other@example.com' };
    const response = await proxy(new NextRequest('http://localhost:3417/api/storage/upload-url'));
    expect(response.status).toBe(200);
    expect(state.signOut).not.toHaveBeenCalled();
  });
});
