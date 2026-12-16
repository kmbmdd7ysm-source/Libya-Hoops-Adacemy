import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { STORAGE_KEYS } from '../config';
import { captureActivity } from '../utils/analytics';
import { useAuth } from './AuthContext';
import { useCart } from './CartContext';
import { useCompare } from './CompareContext';
import { useShoppingScope, useGuestWriteRetry } from './useShoppingScope';
import {
  readScoped,
  readGuestList,
  writeScoped,
  createChannel,
  watchGuestLists,
  clearUserScope,
} from '../services/sync/storage';
import { fetchProfile, upsertProfile } from '../services/sync/cloudState';
import { MAX_COMPARE, MAX_RECENT } from '../services/sync/protocol';
import { sameCustomerList } from '../services/sync/customerSnapshot';
import { createCustomerSync } from '../services/sync/customerSync';
import { pendingCustomerEdits } from '../services/sync/customerEdits';
import { readCheckoutCart } from '../services/checkoutSession';
const C = createContext(null),
  BASES = [
    STORAGE_KEYS.cart,
    STORAGE_KEYS.wishlist,
    STORAGE_KEYS.compare,
    STORAGE_KEYS.recentlyViewed,
  ];
const refs = (values) =>
  (Array.isArray(values) ? values : [])
    .map((v) => (typeof v === 'string' ? { id: v } : v))
    .filter((v) => v?.id);
const ids = (values) => refs(values).map((v) => v.id);

// Reapply only this tab's additions, removals and visits. Other tabs may have
// committed newer edits before their storage notification reaches this tab.
function guestList(field, touched, edited, stored) {
  if (!Array.isArray(stored)) return edited;
  const changes = edited.filter((item) => touched.has(item.id));
  const merged = [...changes, ...refs(stored).filter((item) => !touched.has(item.id))];
  const next = field === 'wishlist' ? merged : merged.slice(0, MAX_RECENT);
  return sameCustomerList(field, next, edited) ? edited : next;
}

export function UserDataProvider({ children }) {
  const auth = useAuth(),
    cart = useCart(),
    compare = useCompare(),
    uid = auth.user?.id || null;
  const isCurrent = useShoppingScope(uid);
  const [wishlist, renderWishlist] = useState([]),
    [recent, setRecent] = useState([]),
    [profile, setProfile] = useState({}),
    [status, setStatus] = useState('local'),
    [notices, setNotices] = useState([]);
  const active = useRef(null),
    skipRender = useRef(),
    channel = useRef(null),
    saveTimer = useRef();
  // Reflect batched toggles immediately, without side effects in a React updater.
  const retry = useGuestWriteRetry(
    !uid && !auth.loading,
    useCallback(() => {
      const scope = active.current;
      return (
        scope &&
        (scope.pending.wishlist.size || scope.pending.recentlyViewed.size || scope.reset.size)
      );
    }, []),
  );
  const currentWishlist = useRef(wishlist);
  const earlyWishlist = useRef(new Set());
  const setWishlist = useCallback((next) => {
    currentWishlist.current = next;
    renderWishlist(next);
  }, []);
  const snapshot = useMemo(
    () => ({
      cart: cart.rawItems,
      wishlist,
      compare: compare.ids,
      recentlyViewed: recent,
    }),
    [cart.rawItems, wishlist, compare.ids, recent],
  );

  const apply = useCallback(
    (state) => {
      cart.replaceItems(state.cart || []);
      compare.replace(ids(state.compare).slice(0, MAX_COMPARE));
      setWishlist(refs(state.wishlist));
      setRecent(refs(state.recentlyViewed).slice(0, MAX_RECENT));
    },
    [cart.replaceItems, compare.replace, setWishlist],
  );

  const reloadProfile = useCallback(async (scope) => {
    const revision = ++scope.profileRevision;
    const value = await fetchProfile(scope.uid, scope.sync.signal);
    if (active.current === scope && revision === scope.profileRevision) setProfile(value || {});
  }, []);

  useLayoutEffect(() => {
    if (auth.loading) return;
    const local = {
      cart: readCheckoutCart(uid),
      wishlist: refs(readScoped(STORAGE_KEYS.wishlist, uid, [])),
      compare: ids(readScoped(STORAGE_KEYS.compare, uid, [])),
      recentlyViewed: refs(readScoped(STORAGE_KEYS.recentlyViewed, uid, [])),
    };
    const scope = {
      uid,
      pending: { wishlist: new Set(), recentlyViewed: new Set() },
      reset: new Set(),
      profileRevision: 0,
      profileWrites: Promise.resolve(),
      sync: null,
      lists: { wishlist: local.wishlist, recentlyViewed: local.recentlyViewed },
    };
    active.current = scope;
    skipRender.current = true;
    setProfile({});
    setNotices([]);
    const early = earlyWishlist.current;
    if (early.size) {
      setWishlist(guestList('wishlist', early, currentWishlist.current, local.wishlist));
      scope.pending.wishlist = early;
      earlyWishlist.current = new Set();
    } else setWishlist(local.wishlist);
    setRecent(local.recentlyViewed);
    if (uid) {
      scope.sync = createCustomerSync(uid, local, {
        apply,
        status: setStatus,
        committed: () => channel.current?.post('account-committed', null, { scope: uid }),
      });
      scope.needsInitialRead = true;
      reloadProfile(scope).catch(() => {});
    } else setStatus('local');
    return () => {
      clearTimeout(saveTimer.current);
      scope.sync?.close();
      active.current = null;
    };
  }, [uid, auth.loading, apply, reloadProfile, setWishlist]);

  useEffect(() => {
    function receiveGuestList(base, fallback = []) {
      const scope = active.current;
      if (!scope || scope.uid !== null || uid) return;
      const isWishlist = base === STORAGE_KEYS.wishlist;
      const field = isWishlist ? 'wishlist' : 'recentlyViewed';
      if (scope.pending[field].size || scope.reset.has(field)) return;
      const raw = readScoped(base, null, fallback, null);
      if (!Array.isArray(raw)) return;
      const stored = refs(raw);
      const list = isWishlist ? stored : stored.slice(0, MAX_RECENT);
      if (sameCustomerList(field, scope.lists[field], list)) return;
      scope.lists[field] = list;
      if (isWishlist) setWishlist(list);
      else setRecent(list);
    }
    const unwatch =
      !uid &&
      watchGuestLists([STORAGE_KEYS.wishlist, STORAGE_KEYS.recentlyViewed], receiveGuestList);
    channel.current = createChannel('lha-user-data', (message) => {
      if (message.scope !== (uid || 'guest') || active.current?.uid !== uid) return;
      if (uid && message.type === 'account-committed' && !active.current.needsInitialRead) {
        active.current.sync.sync().catch(() => {});
      }
      if (message.type === 'wishlist') receiveGuestList(STORAGE_KEYS.wishlist, message.payload);
      if (message.type === 'recent') receiveGuestList(STORAGE_KEYS.recentlyViewed, message.payload);
    });
    return () => {
      if (unwatch) unwatch();
      channel.current?.close();
    };
  }, [uid, setWishlist]);

  useLayoutEffect(() => {
    const scope = active.current;
    if (!scope || scope.uid !== uid || auth.loading) return;
    if (skipRender.current) {
      skipRender.current = false;
      return;
    }
    if (cart.hydratedFor !== uid || compare.hydratedFor !== uid) return;
    for (const [field, key, event] of [
      ['wishlist', STORAGE_KEYS.wishlist, 'wishlist'],
      ['recentlyViewed', STORAGE_KEYS.recentlyViewed, 'recent'],
    ]) {
      // A render caused by another list must not write an obsolete guest snapshot
      // over a change that has already been saved by a different tab.
      if (!uid && scope.lists[field] === snapshot[field]) continue;
      const stored = uid ? readScoped(key, uid, []) : readGuestList(key);
      if (stored === null) continue;
      const next =
        uid || scope.reset.has(field)
          ? snapshot[field]
          : guestList(field, scope.pending[field], snapshot[field], stored);
      const changed = !sameCustomerList(field, next, stored);
      if (changed && !writeScoped(key, uid, next)) continue;
      scope.pending[field].clear();
      scope.reset.delete(field);
      scope.lists[field] = next;
      if (next !== snapshot[field]) {
        if (field === 'wishlist') setWishlist(next);
        else setRecent(next);
      }
      if (!uid && changed) channel.current?.post(event, next, { scope: 'guest' });
    }
    const staged = scope.sync?.stage(snapshot, cart.purchaseApplied);
    if (scope.needsInitialRead) {
      scope.needsInitialRead = false;
      scope.sync.sync().catch(() => {});
    }
    if (staged) {
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => scope.sync.sync().catch(() => {}), 750);
    }
  }, [
    snapshot,
    uid,
    auth.loading,
    cart.hydratedFor,
    compare.hydratedFor,
    cart.purchaseApplied,
    retry,
  ]);

  const retrySync = useCallback(async () => {
    const scope = active.current;
    if (!scope?.sync || scope.uid !== uid) return;
    await Promise.all([scope.sync.sync(), reloadProfile(scope)]);
  }, [uid, reloadProfile]);
  const persist = useCallback(
    () => (active.current?.uid === uid ? active.current.sync?.sync() : undefined),
    [uid],
  );
  useEffect(() => {
    const online = () => retrySync().catch(() => {});
    const offline = () => {
      if (uid) setStatus('offline');
    };
    const checkpoint = () => {
      if (active.current?.uid === uid) active.current?.sync?.checkpoint();
    };
    const visible = () => {
      if (document.visibilityState === 'hidden') return checkpoint();
      if (
        document.visibilityState === 'visible' &&
        active.current?.uid === uid &&
        !active.current?.needsInitialRead
      )
        active.current?.sync?.sync().catch(() => {});
    };
    document.addEventListener('visibilitychange', visible);
    addEventListener('pagehide', checkpoint);
    addEventListener('online', online);
    addEventListener('offline', offline);
    return () => {
      document.removeEventListener('visibilitychange', visible);
      removeEventListener('pagehide', checkpoint);
      removeEventListener('online', online);
      removeEventListener('offline', offline);
    };
  }, [uid, retrySync]);

  const toggleWishlist = useCallback(
      (id) => {
        if (!isCurrent() || typeof id !== 'string' || !id.trim()) return;
        if (!active.current) earlyWishlist.current.add(id);
        if (!uid) active.current?.pending.wishlist.add(id);
        const list = currentWishlist.current;
        const remove = list.some((entry) => entry.id === id);
        setWishlist(
          remove
            ? list.filter((entry) => entry.id !== id)
            : [{ id, updatedAt: new Date().toISOString() }, ...list],
        );
        captureActivity(remove ? 'wishlist_remove' : 'wishlist_add')?.();
      },
      [uid, isCurrent, setWishlist],
    ),
    recordViewed = useCallback(
      (id) => {
        if (!isCurrent() || typeof id !== 'string' || !id.trim()) return;
        if (!uid) active.current?.pending.recentlyViewed.add(id);
        setRecent((s) =>
          [{ id, viewedAt: new Date().toISOString() }, ...s.filter((x) => x.id !== id)].slice(
            0,
            MAX_RECENT,
          ),
        );
      },
      [uid, isCurrent],
    ),
    saveProfile = useCallback(
      async (patch) => {
        const scope = active.current;
        if (!scope || scope.uid !== uid || !isCurrent()) throw new Error('Account changed');
        if (!uid) {
          setProfile((current) => ({ ...current, ...patch }));
          return patch;
        }
        const save = async () => {
          if (scope.sync.signal.aborted) throw new Error('Account changed');
          ++scope.profileRevision;
          const stored = await upsertProfile(uid, patch, scope.sync.signal);
          if (scope.sync.signal.aborted) throw new Error('Account changed');
          ++scope.profileRevision;
          const fields = { ...patch, ...stored };
          if (typeof stored?.marketing_consent === 'boolean')
            fields.marketingConsent = stored.marketing_consent;
          setProfile((current) => ({ ...current, ...fields }));
          return fields;
        };
        const request = scope.profileWrites.then(save);
        scope.profileWrites = request.catch(() => {});
        return request;
      },
      [uid, isCurrent],
    ),
    clearLists = useCallback(() => {
      active.current?.reset.add('wishlist');
      active.current?.reset.add('recentlyViewed');
      setWishlist([]);
      setRecent([]);
    }, [setWishlist]),
    clearPersonalization = useCallback(() => {
      if (!isCurrent()) return false;
      const scope = active.current;
      scope?.sync?.clearPersonalization();
      const hadFavorites = currentWishlist.current.length > 0;
      clearLists();
      if (hadFavorites) captureActivity('wishlist_cleared')?.();
      if (!scope?.sync) return true;
      if (!navigator.onLine) return false;
      return scope.sync.sync().then(
        () =>
          !scope.sync.signal.aborted &&
          navigator.onLine &&
          !pendingCustomerEdits(scope.uid).edits.some((edit) => edit.clear),
        () => false,
      );
    }, [isCurrent, clearLists]),
    clearAuthenticatedState = useCallback(() => {
      if (!isCurrent()) return;
      if (uid) clearUserScope(BASES, uid);
      setProfile({});
      clearLists();
      cart.replaceItems([]);
      compare.replace([]);
      active.current?.sync?.close();
    }, [uid, isCurrent, cart.replaceItems, compare.replace, clearLists]);
  return (
    <C.Provider
      value={useMemo(
        () => ({
          wishlist: ids(wishlist),
          recentlyViewed: ids(recent),
          toggleWishlist,
          hasWishlist: (id) => wishlist.some((x) => x.id === id),
          recordViewed,
          profile,
          saveProfile,
          status,
          notices,
          clearNotices: () => setNotices([]),
          clearPersonalization,
          clearAuthenticatedState,
          flush: () => persist(),
          retrySync,
        }),
        [
          wishlist,
          recent,
          toggleWishlist,
          recordViewed,
          profile,
          saveProfile,
          status,
          notices,
          clearPersonalization,
          clearAuthenticatedState,
          persist,
          retrySync,
        ],
      )}
    >
      {children}
    </C.Provider>
  );
}
export const useUserData = () => useContext(C);
