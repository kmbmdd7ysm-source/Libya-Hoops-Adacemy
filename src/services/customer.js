/** @param {string} action @param {{ body?: any, userId?: string, signal?: AbortSignal }} [options] */
export async function customerRequest(action, options = {}) {
  const { body, userId, signal } = options;
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  const deadline = setTimeout(abort, 18000);
  try {
    const response = await fetch('/api/customer?action=' + encodeURIComponent(action), {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(userId ? { 'X-LHA-Customer-Id': userId } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) {
      // A proxy can return an empty or HTML error page. Account views still
      // need the HTTP status to discard stale private data on session changes.
      const result = await response.json().catch(() => null);
      throw Object.assign(new Error(result?.error || 'Account service unavailable'), {
        status: response.status,
      });
    }
    return await response.json();
  } finally {
    clearTimeout(deadline);
    signal?.removeEventListener('abort', abort);
  }
}
