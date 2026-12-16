import { publicReadDelay } from '../src/utils/retryAfter.js';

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
    if (!response.ok) {
      // Release the connection without parsing or exposing upstream errors.
      response.body?.cancel().catch(() => {});
      const delay = publicReadDelay(response);
      if (delay !== null) {
        pausedUntil = performance.now() + delay;
        throw new Busy(delay);
      }
      throw Object.assign(new Error('public_read_unavailable'), {
        upstreamStatus: response.status,
      });
    }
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
