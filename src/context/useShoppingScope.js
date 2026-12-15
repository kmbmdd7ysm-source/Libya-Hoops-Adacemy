import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';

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
