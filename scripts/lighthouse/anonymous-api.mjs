// The static build has no serverless runtime. Model only the two anonymous
// reads made by the initial home. Never turn other API requests into successes.
const responses = new Map([
  ['/api/customer?action=session', { user: null, requiresPassword: false }],
  ['/api/commerce-settings', { ok: true, usdToLydRate: 9 }],
]);

export function anonymousApi(req, res, next) {
  const response = req.method === 'GET' && responses.get(req.url);
  if (!response) return next();
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'private, no-store');
  return res.end(JSON.stringify(response));
}
