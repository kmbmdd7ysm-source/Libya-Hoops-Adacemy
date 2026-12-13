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
    callback = {
      token,
      promise: customerRequest('redeem', { body: { token } })
        .then((result) => {
          const url = new URL(location.href);
          url.hash = '';
          if (result.requiresPassword) url.searchParams.set('mode', 'reset-password');
          else {
            if (result.user && url.searchParams.get('returnTo') === '/checkout')
              prepareCheckoutSignIn();
            url.searchParams.set('verified', '1');
          }
          location.replace(url.pathname + url.search);
          return result;
        })
        .finally(() => {
          if (callback?.token === token) callback = null;
        }),
    };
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
  useLayoutEffect(() => {
    if (!loading) selectTrackingScope(user?.id);
  }, [loading, user?.id]);
  const confirmSession = useCallback((nextUser, requiresPassword = false) => {
    setUser(nextUser);
    setRecovering(Boolean(requiresPassword));
    setSessionConfirmed(true);
  }, []);
  const refresh = useCallback(async () => {
    const revision = ++sessionRevision.current;
    const data = await customerRequest('session');
    if (sessionRevision.current === revision) {
      confirmSession(sessionUser(data.user), data.requiresPassword);
    }
    return data;
  }, [confirmSession]);
  useEffect(() => {
    let active = true;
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
      if (document.visibilityState === 'visible') refresh().catch(() => {});
    };
    document.addEventListener('visibilitychange', sync);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', sync);
    };
  }, [confirmSession, refresh]);
  useEffect(() => {
    if (loading || (sessionConfirmed && !user)) return;
    const retry = () => refresh().catch(() => {});
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [loading, sessionConfirmed, refresh, user]);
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
        // A prior sign-in cannot resurrect a session after a newer sign-out.
        if (changesSession && change !== changeRevision.current) throw new Error('Account changed');
        let next = null;
        if (result.user) {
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
      reset: (email) => perform('recover', { email }),
      updatePassword: (password) =>
        perform(recovering ? 'redeem' : 'password', { password }, user?.id),
      updateEmail: (email) => perform('change-email', { email }, user?.id),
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
      signOut: (scope) => perform(scope === 'global' ? 'logout-all' : 'logout', {}),
      deleteAccount: async () => {
        const r = await perform('delete-account', {}, user?.id);
        if (r.error) throw r.error;
      },
    };
  }, [user, loading, sessionConfirmed, recovering, refresh, confirmSession]);
  return <C.Provider value={api}>{children}</C.Provider>;
}
export const useAuth = () => useContext(C);
