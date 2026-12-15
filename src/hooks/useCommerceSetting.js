import { useEffect, useState } from 'react';
import { publicReadRecovery } from '../utils/retryAfter';

// Public settings must recover after reconnection and stop authorizing purchases
// when the upstream no longer confirms them.
export function useCommerceSetting(view, parse, empty, enabled = true, refreshMs = 0) {
  const [value, setValue] = useState(empty);
  useEffect(() => {
    if (!enabled) {
      setValue(empty);
      return;
    }
    let request;
    let offline = navigator.onLine === false;
    const recovery = publicReadRecovery(() => refresh(true));
    async function refresh(isRetry = false) {
      if (offline || document.visibilityState === 'hidden' || !recovery.ready()) return;
      request?.abort();
      const controller = new AbortController();
      request = controller;
      const timer = setTimeout(() => {
        controller.abort();
        setValue(empty);
      }, 10000);
      controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
      try {
        const response = await fetch('/api/commerce-settings?view=' + view, {
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          redirect: 'error',
          cache: 'no-store',
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (!response.ok) {
          recovery.defer(response, isRetry);
          setValue(empty);
          return;
        }
        const data = parse(await response.json());
        if (!controller.signal.aborted) setValue(data);
      } catch {
        if (request === controller) setValue(empty);
      } finally {
        clearTimeout(timer);
        if (request === controller) request = null;
      }
    }
    const onVisible = () => refresh();
    const onOnline = () => {
      offline = false;
      void refresh();
    };
    const onOffline = () => {
      offline = true;
      request?.abort();
      request = null;
      setValue(empty);
    };
    void refresh();
    // Keep long-lived public catalogs current, while respecting Retry-After.
    // Never interrupt an in-flight request on a polling tick.
    const poll =
      refreshMs > 0 &&
      setInterval(() => {
        if (!request || request.signal.aborted) void refresh();
      }, refreshMs);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      if (poll) clearInterval(poll);
      recovery.stop();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisible);
      request?.abort();
      request = null;
    };
  }, [view, parse, empty, enabled, refreshMs]);
  return enabled ? value : empty;
}
