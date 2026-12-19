import { selectTrackingScope } from '../services/orderVerification';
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
import { prepareCheckoutSignIn } from '../services/checkoutSession';
import { customerRequest } from '../services/customer';
import { createChannel } from '../services/sync/storage';
import {
  clearCustomerStorage,
  rememberCustomerLifetime,
  revokedCustomers,
} from '../services/customerCleanup';

const C = createContext(null);
const sessionUser = (user) =>
  user
    ? {
        id: user.id,
        email: user.email,
        confirmed_at: user.emailVerifiedAt,
        email_confirmed_at: user.emailVerifiedAt,
        user_metadata: user.profile || {},
        app_metadata: { provider: 'center-vision' },
      }
    : null;
let callback;
export async function bootstrap(location = window.location) {
  const token = new URLSearchParams(location.hash.slice(1)).get('account_action');
  if (!token) return customerRequest('session');
  if (!callback || callback.token !== token) {
    const request = {
      token,
      promise: customerRequest('redeem', { body: { token } })
        .then((result) => {
          const url = new URL(location.href);
          // Another email action or a navigation may have replaced this page
          // while redemption was waiting for the session lock.
          if (
            callback !== request ||
            new URLSearchParams(url.hash.slice(1)).get('account_action') !== token
          )
            return result;
          url.hash = '';
          if (result.requiresPassword) {
            url.searchParams.set('mode', 'reset-password');
            url.hash = 'recovery_id=' + result.recoveryId;
          } else {
            if (result.user && url.searchParams.get('returnTo') === '/checkout')
              prepareCheckoutSignIn();
            url.searchParams.set('verified', '1');
          }
          location.replace(url.pathname + url.search + url.hash);
          return result;
        })
        .finally(() => {
          if (callback === request) callback = null;
        }),
    };
    callback = request;
  }
  return callback.promise;
}
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionConfirmed, setSessionConfirmed] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const sessionRevision = useRef(0);
  const changeRevision = useRef(0);
  const sessionWrites = useRef(Promise.resolve());
  // A revoked permanent customer ID cannot be reused. Retain the tombstone
  // for this mounted app, including while an earlier login reply is in flight.
  const removedIds = useRef(new Set());
  const events = useRef(null);
  const previousUser = useRef(null);
  useLayoutEffect(() => {
    if (loading) return;
    if (previousUser.current && previousUser.current !== user?.id)
      clearCustomerStorage(previousUser.current, false);
    previousUser.current = user?.id;
    if (user?.id) rememberCustomerLifetime(user.id);
    selectTrackingScope(user?.id);
  }, [loading, user?.id]);
  const recoverDeletions = useCallback(() => {
    for (const id of revokedCustomers()) removedIds.current.add(id);
    for (const id of removedIds.current) clearCustomerStorage(id, true);
    if (removedIds.current.has(previousUser.current)) {
      ++sessionRevision.current;
      setUser(null);
      setRecovering(false);
      setSessionConfirmed(true);
    }
  }, []);
  const confirmSession = useCallback((nextUser, requiresPassword = false) => {
    if (removedIds.current.has(nextUser?.id)) return false;
    setUser(nextUser);
    setRecovering(Boolean(requiresPassword));
    setSessionConfirmed(true);
    return true;
  }, []);
  const refresh = useCallback(async () => {
    const revision = ++sessionRevision.current;
    const data = await customerRequest('session');
    if (sessionRevision.current !== revision) return { user: null };
    return confirmSession(sessionUser(data.user), data.requiresPassword) ? data : { user: null };
  }, [confirmSession]);
  useEffect(() => {
    const channel = createChannel('lha-customer-lifecycle', (message) => {
      const id = message.scope;
      if (!id || typeof id !== 'string' || !['logout', 'delete-account'].includes(message.type))
        return;
      // Never send a second logout for a cookie that a newer login may own.
      // Drop local views even if the session check is temporarily offline.
      if (previousUser.current === id) {
        ++sessionRevision.current;
        confirmSession(null);
      }
      if (message.type === 'delete-account') removedIds.current.add(id);
      clearCustomerStorage(id, message.type === 'delete-account');
      if (previousUser.current === id || !previousUser.current) refresh().catch(() => {});
    });
    events.current = channel;
    return () => {
      channel.close();
      events.current = null;
    };
  }, [confirmSession, refresh]);
  useEffect(() => {
    let active = true;
    recoverDeletions();
    const revision = ++sessionRevision.current;
    bootstrap()
      .then((data) => {
        if (active && revision === sessionRevision.current) {
          confirmSession(sessionUser(data.user), data.requiresPassword);
        }
      })
      .catch(() => {
        if (active && revision === sessionRevision.current) setUser(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    const sync = () => {
      if (document.visibilityState === 'visible') {
        // A privacy lock may have blocked physical removal at deletion time.
        recoverDeletions();
        refresh().catch(() => {});
      }
    };
    // Restoring a frozen history entry need not trigger visibilitychange.
    const restore = (event) => {
      if (event.persisted) sync();
    };
    window.addEventListener('pageshow', restore);
    document.addEventListener('visibilitychange', sync);
    return () => {
      active = false;
      window.removeEventListener('pageshow', restore);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [confirmSession, recoverDeletions, refresh]);
  useEffect(() => {
    if (loading || (sessionConfirmed && !user)) return;
    const retry = () => {
      recoverDeletions();
      refresh().catch(() => {});
    };
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [loading, sessionConfirmed, recoverDeletions, refresh, user]);
  const api = useMemo(() => {
    const perform = async (action, body, expectedUser) => {
      const changesSession = [
        'login',
        'password',
        'redeem',
        'logout',
        'logout-all',
        'delete-account',
      ].includes(action);
      const change = changesSession ? ++changeRevision.current : changeRevision.current;
      try {
        const send = () => customerRequest(action, { body, userId: expectedUser });
        // Keep Set-Cookie responses in user-action order too, even on slow links.
        const request = changesSession ? sessionWrites.current.then(send) : send();
        if (changesSession) sessionWrites.current = request.catch(() => {});
        const result = await request;
        if (action === 'delete-account' && result?.deleted !== true)
          throw new Error('Account deletion unconfirmed');
        if (user?.id && ['logout', 'logout-all', 'delete-account'].includes(action)) {
          const removed = action === 'delete-account';
          if (removed) removedIds.current.add(user.id);
          clearCustomerStorage(user.id, removed);
          events.current?.post(removed ? 'delete-account' : 'logout', null, { scope: user.id });
        }
        // A prior sign-in cannot resurrect a session after a newer sign-out.
        if (changesSession && change !== changeRevision.current) throw new Error('Account changed');
        let next = null;
        if (result.user) {
          if (removedIds.current.has(result.user.id)) throw new Error('Account changed');
          ++sessionRevision.current;
          next = sessionUser(result.user);
          confirmSession(next);
        }
        if (action === 'logout' || action === 'logout-all' || action === 'delete-account') {
          ++sessionRevision.current;
          confirmSession(null);
        }
        return { data: { ...result, session: next ? { user: next } : null }, error: null };
      } catch (error) {
        return { data: null, error };
      }
    };
    return {
      user,
      session: user ? { user } : null,
      loading,
      sessionConfirmed,
      configured: true,
      cloudConfigured: true,
      recovering,
      refresh,
      signIn: (email, password) => perform('login', { email, password }),
      signUp: (email, password, metadata, returnTo) =>
        perform('register', {
          email,
          password,
          name: metadata?.display_name || metadata?.fullName,
          returnTo,
        }),
      resendVerification: (email, returnTo) => perform('resend', { email, returnTo }),
      reset: (email, returnTo) =>
        perform('recover', { email, ...(returnTo === '/checkout' ? { returnTo } : {}) }),
      updatePassword: (password, recoveryId) =>
        recovering || recoveryId
          ? perform('redeem', { password, recoveryId })
          : perform('password', { password }, user?.id),
      updateEmail: (email) => perform('change-email', { email }, user?.id),
      applyProfileReceipt: (profile) => {
        setUser((current) =>
          current && current.id === user?.id ? { ...current, user_metadata: profile } : current,
        );
      },
      updateMetadata: async (metadata) => {
        try {
          const { fullName, full_name, ...fields } = metadata;
          if (!fields.display_name && (fullName || full_name))
            fields.display_name = fullName || full_name;
          const profile = await customerRequest('profile', { body: fields, userId: user?.id });
          setUser((current) =>
            current && current.id === user?.id ? { ...current, user_metadata: profile } : current,
          );
          return { data: { user }, error: null };
        } catch (error) {
          return { data: null, error };
        }
      },
      signOut: (scope) => perform(scope === 'global' ? 'logout-all' : 'logout', {}, user?.id),
      deleteAccount: async () => {
        const r = await perform('delete-account', {}, user?.id);
        if (r.error) throw r.error;
      },
    };
  }, [user, loading, sessionConfirmed, recovering, refresh, confirmSession]);
  return <C.Provider value={api}>{children}</C.Provider>;
}
export const useAuth = () => useContext(C);
