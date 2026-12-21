import { useEffect, useState } from 'react';
import { trackCommerceSetting } from '../services/commerceSettings';
import { publicReadRecovery } from '../utils/retryAfter';

// The bag and the current route may need the same public training price table.
// Keep one reader per polled parser. Drop its quote when the last listener leaves.
const catalogs = new WeakMap();

function settingReader(view, parse, empty, refreshMs) {
  const listeners = new Set();
  // A new connection or foreground event must supersede a pending grant
  // check. Only a successful grant read schedules another refresh, so a
  // provider outage cannot start an unbounded background retry loop.
  const grants = view === 'payment-methods';
  let current = empty;
  // Loading is presentation metadata. Never substitute a sentinel for the
  // actual empty value, which is also used to refuse unverified payments.
  let pending = true;
  function signalLoading(next) {
    pending = next;
    listeners.forEach((notify) => notify(current, pending));
  }
  let request;
  let offline;
  let poll;
  let expiry;
  const recovery = publicReadRecovery(() => refresh(true));
  function publish(next) {
    clearTimeout(expiry);
    if (grants) clearTimeout(poll);
    // A hidden tab may skip polling. Expire its quote independently, even
    // when a refresh is blocked by visibility or provider backoff.
    if (refreshMs && current !== empty) trackCommerceSetting(current, 0);
    if (refreshMs && next !== empty) {
      if (grants) poll = setTimeout(onVisible, refreshMs);
      const lifetime = refreshMs + 10000;
      trackCommerceSetting(next, lifetime);
      expiry = setTimeout(() => publish(empty), lifetime);
    }
    current = next;
    signalLoading(false);
  }
  async function refresh(isRetry = false) {
    if (offline || document.visibilityState === 'hidden' || !recovery.ready()) return;
    if (!grants && refreshMs && request && !request.signal.aborted) return;
    request?.abort();
    const controller = new AbortController();
    request = controller;
    if (current === empty && !pending) signalLoading(true);
    const timer = setTimeout(() => {
      controller.abort();
      publish(empty);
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
        publish(empty);
        return;
      }
      const data = parse(await response.json());
      if (!controller.signal.aborted) publish(data);
    } catch {
      if (request === controller) publish(empty);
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
    publish(empty);
  };

  return (notify) => {
    listeners.add(notify);
    notify(current, pending);
    if (listeners.size === 1) {
      offline = navigator.onLine === false;
      if (offline) publish(empty);
      recovery.resume();
      void refresh();
      if (!grants && refreshMs) poll = setInterval(onVisible, refreshMs);
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);
      document.addEventListener('visibilitychange', onVisible);
    }
    return () => {
      listeners.delete(notify);
      if (listeners.size) return;
      clearInterval(poll);
      clearTimeout(expiry);
      recovery.stop();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisible);
      request?.abort();
      request = null;
      publish(empty);
      pending = true;
      if (grants) catalogs.delete(parse);
    };
  };
}

export function useCommerceSetting(view, parse, empty, enabled = true, refreshMs = 0, onPending) {
  const [value, setValue] = useState(empty);
  useEffect(() => {
    const notify = (next, pending) => {
      setValue(next);
      onPending?.(pending);
    };
    if (!enabled) {
      notify(empty, false);
      return;
    }
    if (!refreshMs) return settingReader(view, parse, empty, refreshMs)(notify);
    let subscribe = catalogs.get(parse);
    if (!subscribe) {
      subscribe = settingReader(view, parse, empty, refreshMs);
      catalogs.set(parse, subscribe);
    }
    return subscribe(notify);
  }, [view, parse, empty, enabled, refreshMs, onPending]);
  return enabled ? value : empty;
}
