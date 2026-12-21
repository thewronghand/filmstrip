import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), signOut: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: mocks.getUser, signOut: mocks.signOut } }),
}));

import { getAuthorizedUser } from '@/lib/supabase/auth';

beforeEach(() => {
  vi.stubEnv('ALLOWED_EMAIL', 'Owner@Example.com');
  mocks.getUser.mockReset();
  mocks.signOut.mockReset();
  mocks.signOut.mockResolvedValue({ error: null });
});
afterEach(() => vi.unstubAllEnvs());

describe('server authorization', () => {
  it('returns 401 without a verified user', async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect(await getAuthorizedUser()).toEqual({ status: 401 });
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  it('allows the configured email case-insensitively', async () => {
    const user = { id: 'user-a', email: 'owner@example.COM', email_confirmed_at: '2026-11-18T00:00:00Z', app_metadata: { provider: 'google' } };
    mocks.getUser.mockResolvedValue({ data: { user }, error: null });
    expect(await getAuthorizedUser()).toEqual({ status: 200, user });
  });

  it('signs out and returns 403 for another account or missing configuration', async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'user-b', email: 'other@example.com' } }, error: null });
    expect(await getAuthorizedUser()).toEqual({ status: 403 });
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: 'local' });
    vi.stubEnv('ALLOWED_EMAIL', '');
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'user-a', email: 'owner@example.com' } }, error: null });
    expect(await getAuthorizedUser()).toEqual({ status: 403 });
  });

  it('rejects the allowed email when it did not come from a confirmed Google login', async () => {
    // 이메일 문자열만 같고 다른 provider(이메일 가입)거나 미확인이면 막는다
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'user-c', email: 'owner@example.com', email_confirmed_at: '2026-11-18T00:00:00Z', app_metadata: { provider: 'email' } } }, error: null });
    expect(await getAuthorizedUser()).toEqual({ status: 403 });
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'user-d', email: 'owner@example.com', email_confirmed_at: null, app_metadata: { provider: 'google' } } }, error: null });
    expect(await getAuthorizedUser()).toEqual({ status: 403 });
  });

  it('allows every account in ALLOWED_EMAILS and prefers it over the legacy ALLOWED_EMAIL', async () => {
    vi.stubEnv('ALLOWED_EMAILS', ' a@example.com ,B@Example.com,, ');
    const confirmed = { email_confirmed_at: '2026-12-21T00:00:00Z', app_metadata: { provider: 'google' } };
    for (const email of ['a@example.com', 'b@example.com']) {
      const user = { id: email, email, ...confirmed };
      mocks.getUser.mockResolvedValue({ data: { user }, error: null });
      expect(await getAuthorizedUser()).toEqual({ status: 200, user });
    }
    // ALLOWED_EMAILS가 있으면 예전 ALLOWED_EMAIL은 보지 않는다
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'o', email: 'owner@example.com', ...confirmed } }, error: null });
    expect(await getAuthorizedUser()).toEqual({ status: 403 });
    // 비어 있거나 공백뿐인 ALLOWED_EMAILS는 없는 것과 같다(예전 ALLOWED_EMAIL로)
    vi.stubEnv('ALLOWED_EMAILS', '  ');
    expect(await getAuthorizedUser()).toMatchObject({ status: 200 });
    vi.stubEnv('ALLOWED_EMAILS', ' a@example.com ,B@Example.com,, ');
    // 목록에 있어도 Google 확인 로그인이 아니면 막는다
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'a', email: 'a@example.com', email_confirmed_at: '2026-12-21T00:00:00Z', app_metadata: { provider: 'email' } } }, error: null });
    expect(await getAuthorizedUser()).toEqual({ status: 403 });
  });
});
