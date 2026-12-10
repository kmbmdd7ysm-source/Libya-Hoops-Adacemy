import { afterEach, describe, expect, it, vi } from 'vitest';
import handler, { isPublicSupabaseKey } from '../api/public-config.js';

const token = (role) => ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({ role })).toString('base64url'), 'testsignature'].join('.');
afterEach(() => vi.unstubAllEnvs());
describe('public runtime configuration', () => {
  it('allows public publishable and legacy anon keys only', () => {
    expect(isPublicSupabaseKey('sb_publishable_testfixture1234')).toBe(true);
    expect(isPublicSupabaseKey(token('anon'))).toBe(true);
    expect(isPublicSupabaseKey(token('service_role'))).toBe(false);
    expect(isPublicSupabaseKey('sb_secret_testfixture1234')).toBe(false);
    expect(isPublicSupabaseKey('invalid')).toBe(false);
  });
  it('does not expose accidentally configured server credentials', () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', token('service_role'));
    const res = { setHeader() {}, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    handler({ method: 'GET' }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ configured: false, supabaseUrl: '', supabaseAnonKey: '' });
  });
});
