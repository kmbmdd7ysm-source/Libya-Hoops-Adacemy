import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { trackEvent } from '../utils/analytics';
import { useAuth } from './AuthContext';
import { STORAGE_KEYS } from '../config';
import { readScoped, writeScoped, createChannel } from '../services/sync/storage';
const CompareContext = createContext(null),
  MAX = 4;
export function CompareProvider({ children }) {
  const auth = useAuth(),
    scope = auth.user?.id || null,
    [ids, setIds] = useState([]),
    [hydratedFor,setHydratedFor] = useState(undefined),
    received = useRef(null),
    ready = useRef(false),
    channel = useRef(null);
  useEffect(() => {
    if (auth.loading) return;
    const saved = readScoped(STORAGE_KEYS.compare,scope,[]);
    received.current = Array.isArray(saved) ? saved.slice(0,MAX) : [];
    setHydratedFor(scope);
    setIds(received.current);
    ready.current = false;
  }, [scope, auth.loading]);
  useEffect(() => {
    channel.current?.close();
    channel.current = createChannel('lha-compare', (m) => {
      if (scope || m.type !== 'compare' || m.scope !== 'guest') return;
      const stored = readScoped(STORAGE_KEYS.compare, scope, m.payload);
      if (!Array.isArray(stored)) return;
      received.current = stored.slice(0, MAX);
      setIds(received.current);
    });
    return () => channel.current?.close();
  }, [scope]);
  useEffect(() => {
    if (received.current === ids) {
      ready.current = true;
      return;
    }
    if (auth.loading || !ready.current) return;
    writeScoped(STORAGE_KEYS.compare, scope, ids);
    if (!scope) channel.current?.post('compare', ids, { scope: 'guest', version: Date.now() });
  }, [ids, scope]);
  const toggle = useCallback(
      (id) =>
        setIds((s) => {
          const has = s.includes(id),
            next = has ? s.filter((x) => x !== id) : s.length < MAX ? [...s, id] : s;
          trackEvent(has ? 'comparison_remove' : 'comparison_add', { item_id: id });
          return next;
        }),
      [],
    ),
    remove = useCallback((id) => setIds((s) => s.filter((x) => x !== id)), []),
    clear = useCallback(() => setIds([]), []),
    replace = useCallback((next) => setIds(Array.isArray(next) ? next.slice(0, MAX) : []), []);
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
