import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { captureActivity } from '../utils/analytics';
import { useAuth } from './AuthContext';
import { useShoppingScope, useGuestWriteRetry } from './useShoppingScope';
import { MAX_COMPARE as MAX } from '../services/sync/protocol';
import { STORAGE_KEYS } from '../config';
import {
  readGuestList,
  readScoped,
  writeScoped,
  createChannel,
  watchGuestLists,
} from '../services/sync/storage';
const CompareContext = createContext(null);

const sameIds = (left, right) =>
  left.length === right.length && left.every((id, i) => id === right[i]);

// Keep newer additions in their saved order, and append only this tab's
// additions. A stale removal must not delete an unrelated comparison.
function guestCompare(changes, edited, stored) {
  if (!Array.isArray(stored)) return edited;
  const kept = stored.filter((id) => !changes.has(id));
  const added = edited.filter((id) => changes.has(id));
  return [...kept, ...added].slice(0, MAX);
}
export function CompareProvider({ children }) {
  const auth = useAuth(),
    scope = auth.user?.id || null,
    [ids, setIds] = useState([]),
    [hydratedFor, setHydratedFor] = useState(undefined),
    current = useRef([]),
    received = useRef(null),
    ready = useRef(false),
    changes = useRef(new Set()),
    reset = useRef(false),
    channel = useRef(null);
  const isCurrent = useShoppingScope(scope);
  const retry = useGuestWriteRetry(
    !scope && !auth.loading,
    useCallback(() => reset.current || changes.current.size > 0, []),
  );
  const show = useCallback(
    (next) => {
      if (!isCurrent()) return false;
      current.current = next;
      setIds(next);
      return true;
    },
    [isCurrent],
  );
  useEffect(() => {
    if (auth.loading) return;
    const saved = readScoped(STORAGE_KEYS.compare, scope, []);
    received.current = Array.isArray(saved) ? saved.slice(0, MAX) : [];
    const early = hydratedFor === undefined && changes.current.size > 0;
    setHydratedFor(scope);
    if (early) {
      show(guestCompare(changes.current, current.current, received.current));
      ready.current = true;
      return;
    }
    show(received.current);
    ready.current = false;
    changes.current.clear();
    reset.current = false;
  }, [scope, auth.loading, show]);
  useEffect(() => {
    channel.current?.close();
    function receiveGuestCompare(_base, fallback = []) {
      if (scope || !isCurrent() || current.current !== received.current) return;
      const stored = readScoped(STORAGE_KEYS.compare, null, fallback, null);
      if (!Array.isArray(stored)) return;
      const next = stored.slice(0, MAX);
      if (sameIds(next, current.current)) return;
      received.current = next;
      show(next);
    }
    const unwatch = !scope && watchGuestLists([STORAGE_KEYS.compare], receiveGuestCompare);
    channel.current = createChannel('lha-compare', (m) => {
      if (m.type === 'compare' && m.scope === 'guest')
        receiveGuestCompare(STORAGE_KEYS.compare, m.payload);
    });
    return () => {
      if (unwatch) unwatch();
      channel.current?.close();
    };
  }, [scope, show, isCurrent]);
  useEffect(() => {
    if (received.current === ids) {
      ready.current = true;
      return;
    }
    if (auth.loading || hydratedFor !== scope || !ready.current) return;
    const stored = !scope && readGuestList(STORAGE_KEYS.compare);
    if (stored === null) return;
    const next = scope || reset.current ? ids : guestCompare(changes.current, ids, stored);
    const write = !Array.isArray(stored) || !sameIds(stored, next);
    if (write && !writeScoped(STORAGE_KEYS.compare, scope, next)) return;
    changes.current.clear();
    reset.current = false;
    const changed = !sameIds(ids, next);
    received.current = changed ? next : ids;
    if (changed) show(next);
    if (!scope && write)
      channel.current?.post('compare', next, { scope: 'guest', version: Date.now() });
  }, [ids, scope, auth.loading, hydratedFor, retry]);
  const remove = useCallback(
    (id) => {
      if (!current.current.includes(id)) return;
      if (show(current.current.filter((item) => item !== id))) {
        changes.current.add(id);
        captureActivity('comparison_remove')?.();
      }
    },
    [show],
  );
  const toggle = useCallback(
    (id) => {
      if (typeof id !== 'string' || !id.trim()) return;
      if (current.current.includes(id)) return remove(id);
      if (!isCurrent()) return;
      const latest =
        !scope && ready.current && !reset.current
          ? guestCompare(changes.current, current.current, readGuestList(STORAGE_KEYS.compare))
          : current.current;
      if (latest.includes(id) || latest.length >= MAX) {
        if (!sameIds(current.current, latest)) show(latest);
        return;
      }
      // The owner has been checked at entry. No asynchronous work occurs here.
      show([...latest, id]);
      changes.current.add(id);
      captureActivity('comparison_add')?.();
    },
    [remove, show, scope, isCurrent],
  );
  const clear = useCallback(() => {
    if (!current.current.length) return;
    if (show([])) {
      reset.current = true;
      captureActivity('comparison_remove')?.();
    }
  }, [show]);
  const replace = useCallback(
    (next) => {
      if (show(Array.isArray(next) ? next.slice(0, MAX) : [])) reset.current = true;
    },
    [show],
  );
  return (
    <CompareContext.Provider
      value={useMemo(
        () => ({
          hydratedFor,
          ids,
          count: ids.length,
          has: (id) => ids.includes(id),
          toggle,
          remove,
          clear,
          replace,
          max: MAX,
        }),
        [hydratedFor, ids, toggle, remove, clear, replace],
      )}
    >
      {children}
    </CompareContext.Provider>
  );
}
export const useCompare = () => useContext(CompareContext);
