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
import { STORAGE_KEYS } from '../config';
import { readScoped, writeScoped, createChannel, watchGuestLists } from '../services/sync/storage';
const CompareContext = createContext(null),
  MAX = 4;
export function CompareProvider({ children }) {
  const auth = useAuth(),
    scope = auth.user?.id || null,
    [ids, setIds] = useState([]),
    [hydratedFor, setHydratedFor] = useState(undefined),
    current = useRef([]),
    received = useRef(null),
    ready = useRef(false),
    channel = useRef(null);
  const show = useCallback((next) => {
    current.current = next;
    setIds(next);
  }, []);
  useEffect(() => {
    if (auth.loading) return;
    const saved = readScoped(STORAGE_KEYS.compare, scope, []);
    received.current = Array.isArray(saved) ? saved.slice(0, MAX) : [];
    setHydratedFor(scope);
    show(received.current);
    ready.current = false;
  }, [scope, auth.loading, show]);
  useEffect(() => {
    channel.current?.close();
    function receiveGuestCompare(_base, fallback = []) {
      if (scope) return;
      const stored = readScoped(STORAGE_KEYS.compare, null, fallback);
      if (!Array.isArray(stored)) return;
      const next = stored.slice(0, MAX);
      if (
        next.length === current.current.length &&
        next.every((value, i) => value === current.current[i])
      )
        return;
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
  }, [scope, show]);
  useEffect(() => {
    if (received.current === ids) {
      ready.current = true;
      return;
    }
    if (auth.loading || !ready.current) return;
    writeScoped(STORAGE_KEYS.compare, scope, ids);
    if (!scope) channel.current?.post('compare', ids, { scope: 'guest', version: Date.now() });
  }, [ids, scope]);
  const remove = useCallback(
    (id) => {
      if (!current.current.includes(id)) return;
      show(current.current.filter((item) => item !== id));
      captureActivity('comparison_remove')?.();
    },
    [show],
  );
  const toggle = useCallback(
    (id) => {
      if (current.current.includes(id)) return remove(id);
      if (current.current.length >= MAX) return;
      show([...current.current, id]);
      captureActivity('comparison_add')?.();
    },
    [remove, show],
  );
  const clear = useCallback(() => {
    if (!current.current.length) return;
    show([]);
    captureActivity('comparison_remove')?.();
  }, [show]);
  const replace = useCallback(
    (next) => show(Array.isArray(next) ? next.slice(0, MAX) : []),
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
