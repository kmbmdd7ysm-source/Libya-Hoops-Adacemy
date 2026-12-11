import { publicOrderReceipt } from '../server/order-receipt.js';
import { SESSION, BINDING, ACTION, readCookie, customerCookie } from '../server/customer-cookie.js';

const base = (
  process.env.CENTER_VISION_API_BASE_URL ||
  'https://br-sweet-mountain-b46pgqvs-centerapi.compute.c-6.us-east-2.aws.neon.tech/api'
).replace(/\/$/, '');
const routes = {
  status: ['GET', 'status'],
  'logout-all': ['POST', 'logout-all'],
  session: ['GET', 'session'],
  login: ['POST', 'login'],
  register: ['POST', 'register'],
  logout: ['POST', 'logout'],
  resend: ['POST', 'resend'],
  recover: ['POST', 'recover'],
  redeem: ['POST', 'redeem'],
  'change-email': ['POST', 'change-email'],
  password: ['POST', 'data/password'],
  'delete-account': ['POST', 'data/delete-account'],
  profile: ['GET POST', 'data/profile'],
  state: ['GET POST', 'data/state'],
  addresses: ['GET POST', 'data/addresses'],
  orders: ['GET', 'data/orders'],
};
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Vary', 'Cookie');
  const action = req.query?.action;
  if (typeof action !== 'string' || !Object.hasOwn(routes, action))
    return res.status(404).json({ error: 'unknown_action' });
  const [methods, path] = routes[action];
  if (!methods.split(' ').includes(req.method))
    return res.status(405).json({ error: 'method_not_allowed' });
  if (
    req.method === 'POST' &&
    (req.headers.origin !== 'https://' + req.headers.host ||
      !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''))
  )
    return res.status(403).json({ error: 'invalid_origin' });
  const token = readCookie(req, SESSION);
  const pending = readCookie(req, ACTION);
  if (action === 'session' && (!token || pending))
    return res.status(200).json({ user: null, requiresPassword: Boolean(pending) });
  let body = req.body || {};
  const cookies = [];
  if (Buffer.byteLength(JSON.stringify(body)) > (action === 'profile' ? 285000 : 90000))
    return res.status(413).json({ error: 'request_too_large' });
  const checkoutSignup =
    (action === 'register' || action === 'resend') && body.returnTo === '/checkout';
  if (action === 'register' || action === 'resend') {
    const { returnTo: _returnTo, ...fields } = body;
    body = fields;
  }
  if (action === 'redeem') {
    body = {
      token: body.token || pending,
      binding: readCookie(req, BINDING) || undefined,
      password: body.password,
    };
  }
  const headers = { accept: 'application/json' };
  if (checkoutSignup) headers['x-lha-checkout-return'] = '1';
  if (token) headers.authorization = 'Bearer ' + token;
  if (req.headers['x-lha-customer-id'])
    headers['x-lha-customer-id'] = req.headers['x-lha-customer-id'];
  if (req.method === 'POST') headers['content-type'] = 'application/json';
  try {
    const upstream = await fetch(base + '/v1/lha/customer/' + path, {
      method: req.method,
      headers,
      body: req.method === 'POST' ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(16000),
    });
    if (!upstream.ok) {
      if (upstream.status === 401 && action === 'session') {
        res.setHeader('Set-Cookie', customerCookie(SESSION, ''));
        return res.status(200).json({ user: null });
      }
      if (action === 'redeem' && upstream.status === 400)
        res.setHeader('Set-Cookie', customerCookie(ACTION, ''));
      return res.status(upstream.status).json({
        error:
          upstream.status === 401
            ? 'Invalid credentials or expired session'
            : upstream.status === 409
              ? 'Record changed. Refresh and try again.'
              : 'Account request failed',
      });
    }
    const result = upstream.status === 204 ? {} : await upstream.json();
    if (action === 'orders') {
      const orders = Array.isArray(result) ? result.map(publicOrderReceipt) : null;
      if (
        !orders ||
        orders.some((order) => !order) ||
        new Set(orders.map((order) => order.publicId)).size !== orders.length
      ) {
        return res.status(502).json({ error: 'invalid_center_vision_response' });
      }
      return res.status(200).json(orders);
    }
    if (action === 'session') return res.status(200).json({ user: result });
    if (action === 'register' && /^[A-Za-z0-9_-]{43}$/.test(result.binding || ''))
      cookies.push(customerCookie(BINDING, result.binding, 1800));
    if (action === 'redeem' && result.requiresPassword === true) {
      if (!/^[A-Za-z0-9_-]{43}$/.test(body.token || '')) throw Error();
      cookies.push(customerCookie(ACTION, body.token, 1800));
    }
    if (
      action === 'login' ||
      action === 'password' ||
      (action === 'redeem' && !result.requiresPassword)
    ) {
      const ttl = (Date.parse(result.expiresAt) - Date.now()) / 1000;
      if (
        !/^lha_[A-Za-z0-9_-]{43}$/.test(result.token || '') ||
        !result.user?.id ||
        !Number.isFinite(ttl) ||
        ttl <= 0
      )
        throw Error();
      cookies.push(
        customerCookie(SESSION, result.token, Math.min(ttl, 604800)),
        customerCookie(ACTION, ''),
        customerCookie(BINDING, ''),
      );
      res.setHeader('Set-Cookie', cookies);
      return res.status(200).json({ user: result.user });
    }
    if (action === 'logout' || action === 'logout-all' || action === 'delete-account')
      cookies.push(...[SESSION, ACTION, BINDING].map((key) => customerCookie(key, '')));
    if (cookies.length) res.setHeader('Set-Cookie', cookies);
    return res
      .status(200)
      .json(action === 'register' ? { accepted: result.accepted === true } : result);
  } catch {
    return res.status(503).json({ error: 'account_service_unavailable' });
  }
}
