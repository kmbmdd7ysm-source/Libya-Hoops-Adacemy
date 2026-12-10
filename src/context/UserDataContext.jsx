import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { STORAGE_KEYS } from '../config';
import { useAuth } from './AuthContext';
import { useCart } from './CartContext';
import { useCompare } from './CompareContext';
import { readScoped, writeScoped, createChannel, clearUserScope } from '../services/sync/storage';
import {
  fetchCloudState,
  upsertCloudState,
  fetchProfile,
  upsertProfile,
} from '../services/sync/cloudState';
import {
  MAX_COMPARE,
  MAX_RECENT,
  normalizeIds,
  mergeCartSnapshots,
  mutationId,
} from '../services/sync/protocol';
import { enqueueMutation, queueRead, removeMutation } from '../services/sync/offlineQueue';
import { reconcileCustomerEdits } from '../services/sync/customerSnapshot';
import { readCheckoutCart, pendingGuestCart, finishGuestCart } from '../services/checkoutSession';
const C = createContext(null),
  BASES = [
    STORAGE_KEYS.cart,
    STORAGE_KEYS.wishlist,
    STORAGE_KEYS.compare,
    STORAGE_KEYS.recentlyViewed,
  ];
const ids = (x) => (x || []).map((v) => (typeof v === 'string' ? v : v.id)).filter(Boolean);
export function UserDataProvider({ children }) {
  const auth = useAuth(),
    cart = useCart(),
    compare = useCompare(),
    uid = auth.user?.id || null;
  const [wishlist, setWishlist] = useState([]),
    [recent, setRecent] = useState([]),
    [profile, setProfile] = useState({}),
    [status, setStatus] = useState('local'),
    [notices, setNotices] = useState([]);
  const received = useRef({});
  const lastRender = useRef({ wishlist, recent });
  const confirmed = useRef(null);
  const hydrated = useRef(false),
    timer = useRef(),
    abort = useRef(),
    channel = useRef(null),
    version = useRef(0);
  const snapshot = useCallback(
    () => {
      return {
        cart: cart.items,
        wishlist,
        compare: normalizeIds(compare.ids),
        recentlyViewed: recent,
        version: version.current,
      };
    },
    [cart.items, wishlist, compare.ids, recent],
  );
  const apply = useCallback(
    (s) => {
      cart.replaceItems(s.cart || []);
      compare.replace(ids(s.compare).slice(0, MAX_COMPARE));
      setWishlist(normalizeIds(s.wishlist || []));
      setRecent(normalizeIds(s.recentlyViewed || s.recently_viewed || []).slice(0, MAX_RECENT));
      if (s.profile) setProfile(s.profile);
      version.current = Number(s.version || version.current || 0);
    },
    [cart.replaceItems, compare.replace],
  );
  useEffect(() => {
    channel.current?.close();
    channel.current = createChannel('lha-user-data', (m) => {
      if (m.scope !== (uid || 'guest')) return;
      if (m.type === 'wishlist') {
        received.current.wishlist = normalizeIds(readScoped(STORAGE_KEYS.wishlist, uid, m.payload));
        setWishlist(received.current.wishlist);
      }
      if (m.type === 'recent') {
        received.current.recent = normalizeIds(readScoped(STORAGE_KEYS.recentlyViewed, uid, m.payload)).slice(0, MAX_RECENT);
        setRecent(received.current.recent);
      }
      if (m.type === 'auth-signout' && uid) auth.signOut();
    });
    return () => channel.current?.close();
  }, [uid]);
  useEffect(() => {
    if (auth.loading) return;
    hydrated.current = false;
    version.current = 0;
    confirmed.current = null;
    setProfile({});
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const local = {
      wishlist: readScoped(STORAGE_KEYS.wishlist, uid, []),
      recentlyViewed: readScoped(STORAGE_KEYS.recentlyViewed, uid, []),
      cart: readCheckoutCart(uid),
      compare: readScoped(STORAGE_KEYS.compare, uid, []),
      preferences: {},
      version: 0,
    };
    received.current.wishlist = normalizeIds(local.wishlist);
    received.current.recent = normalizeIds(local.recentlyViewed);
    setWishlist(received.current.wishlist);
    setRecent(received.current.recent);
    if (!uid) {
      setProfile({});
      setStatus('local');
      hydrated.current = true;
      return;
    }
    setStatus('syncing');
    (async () => {
      try {
        const [cloudResult, profileResult] = await Promise.allSettled([
          fetchCloudState(uid),
          fetchProfile(uid),
        ]);
        if (cloudResult.status === 'rejected') throw cloudResult.reason;
        if (controller.signal.aborted) return;
        const cloud = cloudResult.value || {};
        const profileResultValue =
          profileResult.status === 'fulfilled' ? profileResult.value || {} : {};
        const queued = queueRead(uid).filter(change => change.type === 'state');
        const last = queued.at(-1);
        const firstSync = !cloud.version;
        let state = firstSync ? { ...local } : { ...cloud };
        if (last?.base) state = reconcileCustomerEdits(last.base, last.payload, state);
        else if (last && firstSync) state = { ...state, ...last.payload };
        const guestCart = pendingGuestCart(uid);
        if (guestCart.length) state.cart = mergeCartSnapshots(guestCart, state.cart);
        if (firstSync || last?.base || guestCart.length) {
          state.version = Number(cloud.version || 0) + 1;
          await upsertCloudState(uid, state);
        }
        if (controller.signal.aborted) return;
        for (const item of queued) removeMutation(uid,item.id);
        finishGuestCart(uid);
        confirmed.current = state;
        apply({ ...state, profile: profileResultValue });
        setNotices([]);
        version.current = state.version;
        hydrated.current = true;
        setStatus('synced');
      } catch {
        if (controller.signal.aborted) return;
        hydrated.current = false;
        setStatus(navigator.onLine ? 'error' : 'offline');
      }
    })();
    return () => controller.abort();
  }, [uid, auth.loading]);
  useEffect(() => {
    if (lastRender.current.wishlist === wishlist) return;
    lastRender.current.wishlist = wishlist;
    if (!hydrated.current || received.current.wishlist === wishlist) return;
    writeScoped(STORAGE_KEYS.wishlist, uid, wishlist);
    channel.current?.post('wishlist', wishlist, { scope: uid || 'guest', version: version.current });
  }, [wishlist]);
  useEffect(() => {
    if (lastRender.current.recent === recent) return;
    lastRender.current.recent = recent;
    if (!hydrated.current || received.current.recent === recent) return;
    writeScoped(STORAGE_KEYS.recentlyViewed, uid, recent);
    channel.current?.post('recent', recent, { scope: uid || 'guest', version: version.current });
  }, [recent]);
  const persist = useCallback(
    async (state = snapshot()) => {
      if (!uid || !hydrated.current) return;
      const currentScope = abort.current;
      const next = {
        ...state,
        version: Math.max(version.current, Number(state.version || 0)) + 1,
        mutationId: mutationId(),
      };
      if (!navigator.onLine) {
        enqueueMutation(uid, { id: next.mutationId, type: 'state', base: confirmed.current, payload: next });
        setStatus('offline');
        return;
      }
      setStatus('syncing');
      const queuedIds = queueRead(uid).map(item => item.id);
      const saved = await upsertCloudState(uid, next);
      if (currentScope?.signal.aborted) return;
      confirmed.current = next;
      queuedIds.forEach(id => removeMutation(uid,id));
      version.current = Number(saved?.version || next.version);
      setStatus('synced');
    },
    [uid, snapshot],
  );
  useEffect(() => {
    if (!uid || !hydrated.current) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () =>
        persist().catch(() => {
          enqueueMutation(uid, { id: mutationId(), type: 'state', base: confirmed.current, payload: snapshot() });
          setStatus(navigator.onLine ? 'error' : 'offline');
        }),
      750,
    );
    return () => clearTimeout(timer.current);
  }, [uid, cart.items, wishlist, compare.ids, recent, profile, persist, snapshot]);
  const retrySync = useCallback(async () => {
    if (!uid) return;
    const currentScope = abort.current;
    setStatus('syncing');
    try {
      const [cloud, remoteProfile] = await Promise.all([fetchCloudState(uid), fetchProfile(uid)]);
      if (currentScope?.signal.aborted) return;
      const queued = queueRead(uid).filter(change => change.type === 'state');
      const before = confirmed.current || queued.at(-1)?.base;
      const state = before ? reconcileCustomerEdits(before, snapshot(), cloud || {}) : { ...cloud };
      const guestCart = pendingGuestCart(uid);
      if (guestCart.length) state.cart = mergeCartSnapshots(guestCart, state.cart);
      state.version = Number(cloud?.version || 0) + 1;
      await upsertCloudState(uid, state);
      if (currentScope?.signal.aborted) return;
      queued.forEach(item => removeMutation(uid,item.id));
      finishGuestCart(uid);
      confirmed.current = state;
      apply({ ...state, profile: remoteProfile });
      setNotices([]);
      hydrated.current = true;
      setStatus('synced');
    } catch (error) {
      if (!currentScope?.signal.aborted) setStatus(navigator.onLine ? 'error' : 'offline');
      throw error;
    }
  }, [uid, snapshot, apply]);
  useEffect(() => {
    const online = () => { retrySync().catch(() => {}); };
    const offline = () => uid && setStatus('offline');
    addEventListener('online', online);
    addEventListener('offline', offline);
    return () => {
      removeEventListener('online', online);
      removeEventListener('offline', offline);
    };
  }, [uid, retrySync]);

  const toggleWishlist = useCallback(
      (id) =>
        setWishlist((s) =>
          s.some((x) => x.id === id)
            ? s.filter((x) => x.id !== id)
            : [{ id, updatedAt: new Date().toISOString() }, ...s],
        ),
      [],
    ),
    recordViewed = useCallback(
      (id) =>
        setRecent((s) =>
          [{ id, viewedAt: new Date().toISOString() }, ...s.filter((x) => x.id !== id)].slice(
            0,
            MAX_RECENT,
          ),
        ),
      [],
    ),
    saveProfile = useCallback(
      async (p) => {
        const clean = { ...profile, ...p };
        if (uid) {
          const stored = await upsertProfile(uid, p);
          if (typeof stored?.marketing_consent === 'boolean') {
            clean.marketingConsent = stored.marketing_consent;
            clean.marketing_consent = stored.marketing_consent;
          }
        }
        setProfile(clean);
        return clean;
      },
      [uid, profile],
    ),
    clearPersonalization = useCallback(() => {
      setRecent([]);
      setWishlist([]);
    }, []),
    clearAuthenticatedState = useCallback(() => {
      if (uid) clearUserScope(BASES, uid);
      setProfile({});
      setWishlist([]);
      setRecent([]);
      cart.replaceItems([]);
      compare.replace([]);
      hydrated.current = false;
    }, [uid, cart.replaceItems, compare.replace]);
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
