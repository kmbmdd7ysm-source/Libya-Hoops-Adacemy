import { centerVisionBase } from '../server/center-vision.js';
import { createHash } from 'node:crypto';
import { renewalReceipt, renewalPage } from '../server/training-renewals.js';
import { publicOrderReceipt } from '../server/order-receipt.js';
import { SESSION, BINDING, ACTION, readCookie, customerCookie } from '../server/customer-cookie.js';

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
  training: ['GET', 'data/training'],
  'training-file': ['GET', 'data/training-file'],
  renewals: ['GET POST', 'data/renewals'],
};

// Only documented fields can enter the browser. Keep legacy aliases read by AccountPage.
const profileFields = [
  'first_name',
  'last_name',
  'display_name',
  'phone',
  'avatar_url',
  'preferred_language',
  'preferred_country',
  'preferred_currency',
  'preferred_size',
  'preferred_categories',
  'preferred_colors',
  'marketing_consent',
  'marketing_version',
  'firstName',
  'lastName',
  'displayName',
  'fullName',
  'avatarUrl',
  'preferredCountry',
  'preferredCurrency',
];
const addressFields = [
  'id',
  'label',
  'first_name',
  'last_name',
  'company',
  'address_line_1',
  'address_line_2',
  'city',
  'region',
  'postal_code',
  'country',
  'phone',
  'is_default',
  'updated_at',
  'created_at',
];
function pickFields(record, fields) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return null;
  const result = {};
  for (const field of fields) {
    if (!Object.hasOwn(record, field)) continue;
    const value = record[field];
    if (field === 'marketing_consent' || field === 'is_default') {
      if (typeof value !== 'boolean') return null;
    } else if (field === 'marketing_version') {
      if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) return null;
    } else if (field === 'preferred_categories' || field === 'preferred_colors') {
      if (
        !Array.isArray(value) ||
        value.length > 32 ||
        value.some((item) => typeof item !== 'string')
      )
        return null;
    } else if (value !== null && typeof value !== 'string') return null;
    result[field] = value;
  }
  return result;
}

// An archived operation is a read-only conflict, never an acknowledgement
// of the requested revision. Return only proof for ids this client submitted.
function replayReceipt({ version, replayed }, body) {
  if (version < 1 || version + 1 !== body.version || !replayed) return null;
  const confirmed = {};
  let count = 0;
  for (const [key, pattern] of Object.entries({
    cartEditReceipts: /^[a-zA-Z0-9_:-]{1,128}$/,
    purchaseReceipts: /^LH-ORD-\d{7,}$/,
  })) {
    const list = replayed[key];
    if (
      !Array.isArray(list) ||
      list.length > 128 ||
      new Set(list).size !== list.length ||
      list.some(
        (id) =>
          typeof id !== 'string' ||
          !pattern.test(id) ||
          !Array.isArray(body[key]) ||
          !body[key].includes(id),
      )
    )
      return null;
    confirmed[key] = list;
    count += list.length;
  }
  return count ? { version, replayed: confirmed } : null;
}

function stateReceipt(result, body, write) {
  const expected = body.version;
  if (!Number.isSafeInteger(result?.version) || result.version < 0) return null;
  if (write)
    return Object.hasOwn(result, 'replayed')
      ? replayReceipt(result, body)
      : result.version === expected && result.version > 0
        ? { version: result.version }
        : null;
  const state = { version: result.version };
  if (Object.hasOwn(result, 'cartEditReceipts')) {
    const edits = result.cartEditReceipts;
    if (
      !Array.isArray(edits) ||
      edits.length > 128 ||
      edits.some((id) => typeof id !== 'string' || !/^[a-zA-Z0-9_:-]{1,128}$/.test(id)) ||
      new Set(edits).size !== edits.length
    )
      return null;
    state.cartEditReceipts = edits;
  }
  if (Object.hasOwn(result, 'purchaseReceipts')) {
    const receipts = result.purchaseReceipts;
    if (
      !Array.isArray(receipts) ||
      receipts.length > 128 ||
      receipts.some((id) => typeof id !== 'string' || !/^LH-ORD-\d{7,}$/.test(id)) ||
      new Set(receipts).size !== receipts.length
    )
      return null;
    state.purchaseReceipts = receipts;
  }
  for (const key of ['cart', 'compare', 'wishlist', 'recentlyViewed']) {
    if (result.version === 0 && !Object.hasOwn(result, key)) continue;
    if (!Array.isArray(result[key])) return null;
    state[key] = result[key];
  }
  return state;
}

function addressReceipt(result, save) {
  const rows = save ? [result] : result;
  if (!Array.isArray(rows) || rows.length > 32) return null;
  const addresses = rows.map((row) => pickFields(row, addressFields));
  if (
    addresses.some((row) => !row?.id?.trim() || typeof row.is_default !== 'boolean') ||
    new Set(addresses.map((row) => row.id)).size !== addresses.length
  )
    return null;
  return save ? addresses[0] : addresses;
}

// Keep the browser contract aligned with Center Vision's publicFields, even if
// the identity service adds private attributes to a session response later.
function publicCustomer(user) {
  if (
    typeof user?.id !== 'string' ||
    !user.id.trim() ||
    typeof user.email !== 'string' ||
    !user.email.trim() ||
    (user.emailVerifiedAt != null && typeof user.emailVerifiedAt !== 'string')
  )
    return null;
  const { id, email, emailVerifiedAt } = user;
  const profile = user.profile == null ? user.profile : pickFields(user.profile, profileFields);
  if (user.profile != null && !profile) return null;
  return { id, email, emailVerifiedAt, profile };
}

const validProof = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
// The cookie is shared by every tab. Bind each password form to the link
// that opened it without returning the credential or the Center's token hash.
const recoveryId = (token) =>
  createHash('sha256').update('lha-recovery-form:').update(token).digest('hex');
const invalidResponse = (res) => res.status(502).json({ error: 'invalid_center_vision_response' });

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
  if (action === 'logout' && !token) {
    if (pending)
      res.setHeader('Set-Cookie', [customerCookie(ACTION, ''), customerCookie(BINDING, '')]);
    return res.status(200).json({});
  }
  const requiresAccount = path.startsWith('data/') || action === 'change-email';
  if (pending && requiresAccount)
    return res.status(401).json({ error: 'Invalid credentials or expired session' });
  let body = req.body || {};
  if (Buffer.byteLength(JSON.stringify(body)) > (action === 'profile' ? 285000 : 90000))
    return res.status(413).json({ error: 'request_too_large' });
  const accountLink = ['register', 'resend', 'recover'].includes(action);
  const checkoutReturn = accountLink && body.returnTo === '/checkout';
  if (accountLink) {
    const { returnTo: _returnTo, ...fields } = body;
    body = fields;
  }
  if (action === 'redeem') {
    // Reject an unhashable password here without consuming a valid recovery cookie.
    if (
      body.password != null &&
      (typeof body.password !== 'string' ||
        body.password.length < 8 ||
        Buffer.byteLength(body.password) > 72)
    )
      return res.status(400).json({ error: 'Account request failed' });
    if (
      body.password != null &&
      (body.token !== undefined || !pending || body.recoveryId !== recoveryId(pending))
    )
      return res.status(409).json({ error: 'Expired session' });
    body = {
      token: body.password != null ? pending : body.token,
      binding: readCookie(req, BINDING) || undefined,
      password: body.password,
    };
  }
  const headers = { accept: 'application/json' };
  if (
    (action === 'renewals' || action === 'training-file') &&
    (!token || !req.headers['x-lha-customer-id'])
  )
    return res.status(401).json({ error: 'Account required' });
  if (action === 'training-file') {
    const ref = req.headers['x-lha-training-page'];
    if (typeof ref !== 'string' || !/^LHA-E-\d{1,20}$/.test(ref))
      return res.status(400).json({ error: 'Invalid enrollment' });
    headers['x-lha-training-page'] = ref;
  }
  if (action === 'training' || (action === 'renewals' && req.method === 'GET')) {
    const page = req.headers['x-lha-training-page'] ?? 'first';
    if (typeof page !== 'string' || (page !== 'first' && !/^LHA-E-\d{1,20}$/.test(page)))
      return res.status(400).json({ error: 'Invalid training page' });
    headers['x-lha-training-page'] = page;
  }
  if (action === 'orders') {
    const after = req.headers['x-lha-orders-page'] ?? 'first';
    if (typeof after !== 'string' || (after !== 'first' && !/^LH-ORD-\d{7,20}$/.test(after)))
      return res.status(400).json({ error: 'Invalid order page' });
    headers['x-lha-orders-page'] = after;
  }
  if (checkoutReturn) headers['x-lha-checkout-return'] = '1';
  if (token && (requiresAccount || ['session', 'logout', 'logout-all'].includes(action)))
    headers.authorization = 'Bearer ' + token;
  if (req.headers['x-lha-customer-id'])
    headers['x-lha-customer-id'] = req.headers['x-lha-customer-id'];
  if (req.method === 'POST') headers['content-type'] = 'application/json';
  try {
    const upstream = await fetch(centerVisionBase() + '/v1/lha/customer/' + path, {
      method: req.method,
      headers,
      body: req.method === 'POST' ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(16000),
    });
    if (!upstream.ok) {
      upstream.body?.cancel().catch(() => {});
      if (upstream.status === 401 && action === 'session') {
        res.setHeader('Set-Cookie', customerCookie(SESSION, ''));
        return res.status(200).json({ user: null });
      }
      if (action === 'redeem' && upstream.status === 400 && (!pending || pending === body.token))
        res.setHeader('Set-Cookie', customerCookie(ACTION, ''));
      return res.status(upstream.status).json({
        error:
          upstream.status === 401
            ? action === 'login'
              ? 'Invalid credentials'
              : 'Expired session'
            : upstream.status === 409
              ? 'Record changed. Refresh and try again.'
              : 'Account request failed',
      });
    }
    if (action === 'orders' && upstream.status !== 200) return invalidResponse(res);
    const result = upstream.status === 204 ? {} : await upstream.json();
    if (action === 'training-file') {
      const ref = headers['x-lha-training-page'];
      const pdf = result?.pdf;
      if (
        upstream.status !== 200 ||
        result?.enrollmentPublicId !== ref ||
        typeof pdf !== 'string' ||
        pdf.length > 4194304 ||
        !pdf.startsWith('JVBERi0') ||
        Buffer.from(pdf, 'base64').toString('base64') !== pdf
      )
        return invalidResponse(res);
      return res.status(200).json({ enrollmentPublicId: ref, pdf });
    }
    if (action === 'status') {
      if (result?.authority !== 'center-vision' || typeof result.available !== 'boolean')
        return invalidResponse(res);
      return res.status(200).json({ available: result.available, authority: result.authority });
    }
    if (requiresAccount && ['profile', 'state', 'addresses'].includes(action)) {
      const receipt =
        action === 'profile'
          ? pickFields(result, profileFields)
          : action === 'state'
            ? stateReceipt(result, body, req.method === 'POST')
            : addressReceipt(result, req.method === 'POST' && body.op === 'save');
      if (
        action === 'profile' &&
        req.method === 'POST' &&
        body.marketing_version !== undefined &&
        (!receipt?.marketing_version || receipt.marketing_consent !== body.marketing_consent)
      )
        return invalidResponse(res);
      return receipt ? res.status(200).json(receipt) : invalidResponse(res);
    }
    if (action === 'renewals') {
      if (upstream.status !== 200) return invalidResponse(res);
      if (req.method === 'POST') {
        const receipt = renewalReceipt(result, body);
        return receipt ? res.status(200).json(receipt) : invalidResponse(res);
      }
      const page = renewalPage(result, headers['x-lha-training-page']);
      return page ? res.status(200).json(page) : invalidResponse(res);
    }
    if (action === 'training') {
      const legacy = Array.isArray(result);
      const batch = legacy ? result : result?.plans;
      const next = legacy ? null : result?.next;
      if (
        !Array.isArray(batch) ||
        batch.length > 50 ||
        (legacy && headers['x-lha-training-page'] !== 'first') ||
        (next !== null &&
          (typeof next !== 'string' ||
            !/^LHA-E-\d{1,20}$/.test(next) ||
            next === headers['x-lha-training-page']))
      )
        return invalidResponse(res);
      const fields = [
        'enrollmentPublicId',
        'programPublicId',
        'startDate',
        'endDate',
        'nameAr',
        'nameEn',
        'materialAr',
        'materialEn',
      ];
      const plans = batch.map((item) => pickFields(item, fields));
      if (
        plans.some(
          (item) =>
            !item ||
            fields.some(
              (key) =>
                typeof item[key] !== 'string' || !item[key].trim() || item[key].length > 8000,
            ) ||
            !/^LHA-E-\d+$/.test(item.enrollmentPublicId) ||
            !/^LHA-ONLINE-OT9\d{12}$/.test(item.programPublicId) ||
            !(Date.parse(item.startDate) <= Date.now() && Date.now() < Date.parse(item.endDate)),
        ) ||
        new Set(plans.map((item) => item.programPublicId)).size !== plans.length
      )
        return invalidResponse(res);
      if (next) res.setHeader('X-LHA-Training-Next', next);
      return res.status(200).json(plans);
    }
    if (action === 'orders') {
      const paged = !Array.isArray(result);
      if (paged && typeof result?.more !== 'boolean') return invalidResponse(res);
      const batch = paged ? result.orders : result;
      const orders = Array.isArray(batch) ? batch.map(publicOrderReceipt) : null;
      if (
        !orders ||
        orders.some((order) => !order) ||
        new Set(orders.map((order) => order.publicId)).size !== orders.length
      ) {
        return invalidResponse(res);
      }
      if (paged && result.more) {
        if (orders.length !== 50) return invalidResponse(res);
        res.setHeader('X-LHA-Orders-Next', orders.at(-1).publicId);
      }
      return res.status(200).json(orders);
    }
    if (action === 'session') {
      const user = publicCustomer(result);
      return user ? res.status(200).json({ user }) : invalidResponse(res);
    }
    if (['register', 'resend', 'recover', 'change-email'].includes(action)) {
      if (result?.accepted !== true) return invalidResponse(res);
      if (action === 'register' && validProof(result.binding))
        res.setHeader('Set-Cookie', [customerCookie(BINDING, result.binding, 1800)]);
      return res.status(200).json({ accepted: true });
    }
    if (action === 'redeem' && result?.requiresPassword === true) {
      if (!validProof(body.token) || body.password != null) return invalidResponse(res);
      res.setHeader('Set-Cookie', [customerCookie(ACTION, body.token, 1800)]);
      return res.status(200).json({ requiresPassword: true, recoveryId: recoveryId(body.token) });
    }
    if (action === 'login' || action === 'password' || action === 'redeem') {
      const user = publicCustomer(result?.user);
      const ttl =
        typeof result?.expiresAt === 'string'
          ? (Date.parse(result.expiresAt) - Date.now()) / 1000
          : NaN;
      if (
        !user ||
        (action === 'login' &&
          typeof body.email === 'string' &&
          body.email.trim().toLowerCase() !== user.email.trim().toLowerCase()) ||
        (action === 'password' &&
          headers['x-lha-customer-id'] &&
          headers['x-lha-customer-id'] !== user.id) ||
        (action === 'redeem' &&
          result.requiresPassword !== undefined &&
          result.requiresPassword !== false) ||
        typeof result.token !== 'string' ||
        !/^lha_[A-Za-z0-9_-]{43}$/.test(result.token) ||
        !Number.isFinite(ttl) ||
        ttl < 1
      )
        throw Error();
      res.setHeader('Set-Cookie', [
        customerCookie(SESSION, result.token, Math.min(ttl, 604800)),
        customerCookie(ACTION, ''),
        customerCookie(BINDING, ''),
      ]);
      return res.status(200).json({ user });
    }
    const deletion = action === 'delete-account';
    if (
      deletion
        ? result?.deleted !== true
        : !['logout', 'logout-all'].includes(action) || upstream.status !== 204
    )
      return invalidResponse(res);
    res.setHeader(
      'Set-Cookie',
      [SESSION, ACTION, BINDING].map((key) => customerCookie(key, '')),
    );
    return res.status(200).json(deletion ? { deleted: true } : {});
  } catch {
    return res.status(503).json({ error: 'account_service_unavailable' });
  }
}
