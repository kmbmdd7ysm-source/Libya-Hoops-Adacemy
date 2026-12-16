// Only accept a delta in whole seconds or a canonical HTTP date. Date.parse
// alone also accepts strings like "1.5" as dates. Keep local timers bounded.
export function retryAfterMs(header, now = Date.now()) {
  if (typeof header !== 'string') return null;
  const value = header.trim();
  let delay;
  if (/^\d+$/.test(value)) {
    delay = Number(value) * 1000;
  } else {
    const date = Date.parse(value);
    if (!Number.isFinite(date) || new Date(date).toUTCString() !== value) return null;
    delay = date - now;
  }
  return Math.min(3_600_000, Math.max(1000, delay));
}

export function publicReadDelay(response) {
  const delay = retryAfterMs(response.headers?.get('retry-after'));
  if (response.status === 429) return delay ?? 60_000;
  return response.status === 503 ? delay : null;
}

// Only for idempotent public reads. A second busy reply still gates external
// refresh events but cannot schedule a chain of automatic retries.
export function publicReadRecovery(retry) {
  let until = 0;
  let timer;
  let automatic = false;
  function schedule(wait) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      until = 0;
      retry();
    }, wait);
  }
  return {
    ready() {
      if (performance.now() < until) return false;
      clearTimeout(timer);
      until = 0;
      automatic = false;
      return true;
    },
    defer(response, isRetry) {
      const delay = publicReadDelay(response);
      if (delay === null) return;
      // Spread client retries after the deadline, never before it.
      const wait = delay + Math.floor(Math.random() * 1000);
      until = performance.now() + wait;
      automatic = !isRetry;
      if (automatic) schedule(wait);
    },
    // A public view can briefly have no listeners during navigation. Restore
    // only its original one-shot retry and keep the deadline unchanged.
    resume() {
      const remaining = until - performance.now();
      if (automatic && remaining > 0) schedule(remaining);
    },
    stop() {
      clearTimeout(timer);
    },
  };
}
