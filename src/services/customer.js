// This holds an identifier only for the current document. A different tab may
// have changed the cookie before the user clicks logout here.
let confirmedId;
let sessionRevision = 0;
let confirmedRevision = 0;
const endsSession = new Set(['logout', 'logout-all', 'delete-account']);
const sessionWrites = new Set(['login', 'redeem', 'password', ...endsSession]);

// WebViews may support AbortController without AbortSignal.throwIfAborted.
function checkAborted(signal) {
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
}

// A late 401 from a session read can clear a cookie issued by a newer login.
// Serialize cookie writes across tabs. Private data reads do not need this lock.
async function withSessionLock(action, signal, run) {
  if (action !== 'session' && action !== 'register' && !sessionWrites.has(action)) return run();
  let started = false;
  try {
    if (!globalThis.navigator?.locks?.request) return run();
    return await navigator.locks.request(
      'lha-customer-session',
      { mode: action === 'session' ? 'shared' : 'exclusive', signal },
      () => {
        started = true;
        return run();
      },
    );
  } catch (error) {
    // Some private browsers expose the API but deny lock acquisition.
    // Never retry an operation whose callback has already started.
    if (started || signal.aborted) throw error;
    return run();
  }
}

/** @param {string} action @param {{ body?: any, userId?: string, signal?: AbortSignal, orderPage?: string, trainingPage?: string, nextPage?: (next: string|null) => void }} [options] */
export async function customerRequest(action, options = {}) {
  const { body, signal } = options;
  const userId = options.userId || (endsSession.has(action) ? confirmedId : undefined);
  const tracksSession = action === 'session' || sessionWrites.has(action);
  const revision = tracksSession ? ++sessionRevision : sessionRevision;
  const startedAtRevision = confirmedRevision;
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  const deadline = setTimeout(abort, 18000);
  try {
    return await withSessionLock(action, controller.signal, async () => {
      checkAborted(controller.signal);
      const response = await fetch('/api/customer?action=' + encodeURIComponent(action), {
        method: body === undefined ? 'GET' : 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        headers: {
          Accept: 'application/json',
          ...(action === 'orders' && options.orderPage
            ? { 'X-LHA-Orders-Page': options.orderPage }
            : {}),
          ...((action === 'renewals' || action === 'training-file') && options.trainingPage
            ? { 'X-LHA-Training-Page': options.trainingPage }
            : {}),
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
      if (action === 'orders' && response.status !== 200) throw Error('order_history_unavailable');
      const result = await response.json();
      checkAborted(controller.signal);
      if (tracksSession && revision > confirmedRevision) {
        confirmedId = result?.user?.id;
        confirmedRevision = revision;
      } else if (
        !tracksSession &&
        userId &&
        startedAtRevision !== confirmedRevision &&
        userId !== confirmedId
      ) {
        throw Object.assign(new Error('Account changed'), { status: 409 });
      }
      if (action === 'orders') options.nextPage?.(response.headers.get('x-lha-orders-next'));
      return result;
    });
  } finally {
    clearTimeout(deadline);
    signal?.removeEventListener('abort', abort);
  }
}
