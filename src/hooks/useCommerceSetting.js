import { useEffect, useState } from 'react';

// Public settings must recover after reconnection and stop authorizing purchases
// when the upstream no longer confirms them.
export function useCommerceSetting(view, parse, empty) {
  const [value, setValue] = useState(empty);
  useEffect(() => {
    let request;
    function refresh() {
      if (document.visibilityState === 'hidden') return;
      request?.abort();
      const controller = new AbortController();
      request = controller;
      const timer = setTimeout(() => {
        controller.abort();
        if (request === controller) setValue(empty);
      }, 10000);
      controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
      fetch('/api/commerce-settings?view=' + view, {
        credentials: 'same-origin',
        redirect: 'error',
        cache: 'no-store',
        signal: controller.signal,
      })
        .then(async (response) => {
          if (!response.ok) throw new Error('Setting unavailable');
          const data = parse(await response.json());
          if (request === controller && !controller.signal.aborted) setValue(data);
        })
        .catch(() => {
          if (request === controller) setValue(empty);
        })
        .finally(() => clearTimeout(timer));
    }
    const offline = () => {
      request?.abort();
      request = null;
      setValue(empty);
    };
    refresh();
    window.addEventListener('online', refresh);
    window.addEventListener('offline', offline);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', offline);
      document.removeEventListener('visibilitychange', refresh);
      request?.abort();
      request = null;
    };
  }, [view, parse, empty]);
  return value;
}
