/** @param {string} action @param {{ body?: any, userId?: string, signal?: AbortSignal }} [options] */
export async function customerRequest(action, options = {}) {
  const { body, userId, signal } = options;
  const response = await fetch('/api/customer?action=' + encodeURIComponent(action), {
    method: body === undefined ? 'GET' : 'POST', credentials:'same-origin', cache:'no-store', redirect:'error',
    headers: { Accept:'application/json', ...(body === undefined ? {} : { 'Content-Type':'application/json' }),
      ...(userId ? { 'X-LHA-Customer-Id':userId } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body), signal:signal || AbortSignal.timeout(18000),
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error || 'Account service unavailable'), { status:response.status });
  return result;
}
