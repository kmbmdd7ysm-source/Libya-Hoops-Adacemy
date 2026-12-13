// Each reader is scoped to one fixed public GET in one warm server instance.
// Never share cookies, customer data, arbitrary URLs or order operations.
// Allow occasional bursts, then leave headroom for other Center Vision callers.
const BURST = 8;
const INTERVAL_MS = 600;

class Busy extends Error {
  constructor(ms) {
    super('public_read_busy');
    this.seconds = Math.max(1, Math.ceil(ms / 1000));
  }
}

function retryDelay(header) {
  const value = header?.trim() ?? '';
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(ms) && ms > 0 ? ms : 60000;
}

export function indicateBusy(res, error) {
  if (error instanceof Busy) res.setHeader('Retry-After', String(error.seconds));
}

export function sharePublicRead(request, parse) {
  let pending;
  let nextSlot = 0;
  let pausedUntil = 0;

  async function read() {
    const now = performance.now();
    if (pausedUntil > now) throw new Busy(pausedUntil - now);

    // Queue before opening a connection. Callers arriving during this wait
    // join one fresh read instead of consuming a slot or reusing old stock.
    const wait = nextSlot - (BURST - 1) * INTERVAL_MS - now;
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, Math.ceil(wait)));
    nextSlot = Math.max(nextSlot, performance.now()) + INTERVAL_MS;

    const response = await request();
    if (response.status === 429) {
      const delay = retryDelay(response.headers.get('retry-after'));
      pausedUntil = performance.now() + delay;
      throw new Busy(delay);
    }
    if (!response.ok) throw new Error('public_read_unavailable');
    return parse(response);
  }

  return () => {
    if (!pending) {
      pending = Promise.resolve()
        .then(read)
        .finally(() => {
          pending = undefined;
        });
    }
    return pending;
  };
}
