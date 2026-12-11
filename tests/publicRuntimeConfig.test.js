import { expect, it, vi } from 'vitest';
import handler from '../api/public-config';
it('serves no external account credentials to cached clients', () => {
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'sb_secret_test_canary');
  try {
    const res = {
      setHeader() {},
      status() {
        return this;
      },
      json: vi.fn(),
    };
    handler({ method: 'GET' }, res);
    expect(res.json).toHaveBeenCalledWith({
      configured: false,
      supabaseUrl: '',
      supabaseAnonKey: '',
    });
  } finally {
    vi.unstubAllEnvs();
  }
});
