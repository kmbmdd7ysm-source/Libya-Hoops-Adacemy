import { afterEach, describe, expect, it, vi } from 'vitest';
import handler from '../api/customer';
const response = () => ({
  statusCode: 0,
  headers: {},
  setHeader(key, val) {
    this.headers[key] = val;
  },
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});
const req = (action, body = {}) => ({
  method: 'POST',
  query: { action },
  body,
  headers: { host: 'app.test', origin: 'https://app.test', 'content-type': 'application/json' },
});
afterEach(() => vi.unstubAllGlobals());
describe('customer gateway', () => {
  it('keeps the raw customer session in a protected cookie', async () => {
    const token = 'lha_' + 'a'.repeat(43);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          token,
          expiresAt: new Date(Date.now() + 3600000),
          user: { id: '1', email: 'buyer@example.test' },
        }),
      ),
    );
    const res = response();
    await handler(req('login', { email: 'buyer@example.test', password: 'fixture' }), res);
    expect(res.statusCode).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain(token);
    expect(res.headers['Set-Cookie'][0]).toContain('HttpOnly; Secure; SameSite=Lax');
  });
  it('rejects foreign origins and unregistered actions before forwarding', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    const foreign = req('logout');
    foreign.headers.origin = 'https://other.test';
    const a = response();
    await handler(foreign, a);
    expect(a.statusCode).toBe(403);
    const b = response();
    await handler(req('constructor'), b);
    expect(b.statusCode).toBe(404);
    expect(f).not.toHaveBeenCalled();
  });
  it('keeps a recovery proof separate from the session and sends no provider credentials to JavaScript', async () => {
    const proof = 'b'.repeat(43);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ requiresPassword: true })),
    );
    const res = response();
    await handler(req('redeem', { token: proof }), res);
    expect(res.headers['Set-Cookie'][0]).toContain('__Host-lha-action=');
    expect(JSON.stringify(res.body)).not.toContain(proof);
    expect(res.body.requiresPassword).toBe(true);
  });
});
