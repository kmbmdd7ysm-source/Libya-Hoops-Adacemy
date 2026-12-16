import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef } from 'react';

// A callback can outlive both its owner and a guest → member → guest cycle.
// Compare this mount's committed scope by identity, not just the customer ID.
export function useShoppingScope(owner) {
  const scope = useMemo(() => ({ owner }), [owner]);
  const active = useRef(null);
  useLayoutEffect(() => {
    active.current = scope;
    return () => {
      active.current = null;
    };
  }, [scope]);
  return useCallback(() => active.current === scope, [scope]);
}

// Retry only while a guest gesture remains uncommitted. These events do not
// fire in the writer when another tab grants more space, so also use resume.
export function useGuestWriteRetry(guest, pending) {
  const [revision, retry] = useReducer((value) => value + 1, 0);
  useEffect(() => {
    if (!guest) return;
    function resume() {
      if (document.visibilityState === 'visible' && pending()) retry();
    }
    window.addEventListener('online', resume);
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      window.removeEventListener('online', resume);
      window.removeEventListener('pageshow', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [guest, pending]);
  return revision;
}
