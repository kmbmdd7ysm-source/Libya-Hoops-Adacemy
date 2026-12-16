import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { revokeAnalyticsConsent } from '../utils/analytics';
import { STORAGE_KEYS } from '../config';
import { createChannel } from '../services/sync/storage';

const CookieContext = createContext(null);
const refused = STORAGE_KEYS.consent + ':refused';
// Some WebViews can read a previous opt-in but reject writes to both stores.
// Keep that denial across provider remounts until a new choice is persisted.
let refusedInMemory = false;
function rememberRefusal() {
  refusedInMemory = true;
  try {
    sessionStorage.setItem(refused, '1');
    refusedInMemory = sessionStorage.getItem(refused) !== '1';
  } catch {
    /* Revoked in memory. */
  }
}

function readConsent() {
  try {
    if (refusedInMemory || sessionStorage.getItem(refused) === '1')
      return { necessary: true, analytics: false };
    const value = JSON.parse(localStorage.getItem(STORAGE_KEYS.consent));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

export function CookieProvider({ children }) {
  const [consent, setConsent] = useState(readConsent);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const notifications = useRef(null);

  useEffect(() => {
    const reflectConsent = (event) => {
      if (event.key !== STORAGE_KEYS.consent && event.key !== null) return;
      const value = readConsent();
      if (value?.analytics !== true) revokeAnalyticsConsent();
      setConsent(value);
    };
    const channel = createChannel('lha-consent', ({ type }) => {
      if (type !== 'refused') return;
      revokeAnalyticsConsent();
      rememberRefusal();
      setConsent({ necessary: true, analytics: false });
    });
    notifications.current = channel;
    window.addEventListener('storage', reflectConsent);
    return () => {
      channel.close();
      notifications.current = null;
      window.removeEventListener('storage', reflectConsent);
    };
  }, []);

  const save = useCallback((analytics) => {
    const value = {
      necessary: true,
      analytics: Boolean(analytics),
      updatedAt: new Date().toISOString(),
      revision: globalThis.crypto?.randomUUID?.(),
    };
    if (!value.analytics) revokeAnalyticsConsent();
    try {
      localStorage.setItem(STORAGE_KEYS.consent, JSON.stringify(value));
      sessionStorage.removeItem(refused);
      refusedInMemory = false;
      const verified = readConsent();
      if (
        verified?.analytics !== value.analytics ||
        verified?.revision !== value.revision ||
        verified?.updatedAt !== value.updatedAt
      )
        throw Error('Consent storage unconfirmed');
    } catch {
      // An old opt-in can remain readable when the quota blocks a new write.
      // Remove it, or retain a separate denial if storage is read-only.
      value.analytics = false;
      try {
        localStorage.removeItem(STORAGE_KEYS.consent);
        if (localStorage.getItem(STORAGE_KEYS.consent) !== null)
          throw Error('Consent removal unconfirmed');
      } catch {
        rememberRefusal();
        notifications.current?.post('refused', null);
      }
    }
    setConsent(value);
    setPreferencesOpen(false);
    if (!value.analytics) revokeAnalyticsConsent();
  }, []);

  const openPreferences = useCallback(() => setPreferencesOpen(true), []);
  const closePreferences = useCallback(() => setPreferencesOpen(false), []);
  const consentIsCurrent = useCallback(() => {
    const stored = readConsent();
    return (
      stored?.analytics === true &&
      stored.revision === consent?.revision &&
      stored.updatedAt === consent?.updatedAt
    );
  }, [consent]);

  const value = useMemo(
    () => ({
      consent,
      save,
      analyticsAllowed: consent?.analytics === true,
      consentIsCurrent,
      preferencesOpen,
      openPreferences,
      closePreferences,
    }),
    [consent, consentIsCurrent, save, preferencesOpen, openPreferences, closePreferences],
  );

  return <CookieContext.Provider value={value}>{children}</CookieContext.Provider>;
}

export const useCookies = () => useContext(CookieContext);
