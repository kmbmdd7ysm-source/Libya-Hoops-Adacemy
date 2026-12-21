import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { commerceConfig, isSupportedDisplayCurrency } from '../config/commerce';
import { fetchUsdToLydRate } from '../services/commerceSettings';
import { isSupportedCountryCode, normalizeCountryCode } from '../data/countries';
import { convertPrice, formatMoney } from '../services/money';
import {
  hasCurrencyPreference,
  normalizeCurrency,
  readCountryPreference,
  readCurrencyPreference,
  writeCountryPreference,
  writeCurrencyPreference,
} from '../services/commercePreferences';
import { createPreferenceSync } from '../services/sync/commercePreferenceSync';
import { fetchProfile } from '../services/sync/cloudState';
import { createChannel, safeRead, safeWrite, scopeKey } from '../services/sync/storage';
import { publicReadRecovery } from '../utils/retryAfter';
import { trackEvent } from '../utils/analytics';
import { useAuth } from './AuthContext';
import { useShoppingScope } from './useShoppingScope';

const CommerceContext = createContext(null);
const CLOUD_DEBOUNCE_MS = 800;
const SAFE_USD_TO_LYD_FALLBACK = 9;
export const isCheckoutRoute = (pathname) => /^\/checkout(?:\/|$)/.test(pathname || '');
const versionKey = (field, uid) => scopeKey('lha-commerce-version-' + field, uid);
function readVersion(field, uid) {
  const version = safeRead(versionKey(field, uid), 0);
  return Number.isSafeInteger(version) && version > 0 ? version : 0;
}

// Before #85 a location estimate wrote LY into local preferences without
// publishing a choice. A version or a fresh account profile confirms intent.
function savedDestination(userId) {
  const saved = readCountryPreference(userId);
  return saved === 'LY' && !readVersion('country', userId) ? '' : saved;
}

function validProfileCurrency(profile) {
  const value = profile?.preferred_currency || profile?.preferredCurrency;
  return isSupportedDisplayCurrency(value) ? value : null;
}

function validProfileCountry(profile) {
  const value = profile?.preferred_country || profile?.preferredCountry;
  return isSupportedCountryCode(value) ? String(value).toUpperCase() : null;
}

export function CommerceProvider({ children }) {
  const auth = useAuth();
  const userId = auth.user?.id || null;
  const isCurrent = useShoppingScope(userId);
  const versions = useRef({ currency: 0, country: 0 });
  const [currency, setCurrencyState] = useState(() => readCurrencyPreference(null));
  const [preferredCountry, setCountryState] = useState(() => savedDestination(userId));
  const [detectedCountry, setDetectedCountry] = useState('');
  const countryCode = preferredCountry || detectedCountry;
  const [preferenceStatus, setPreferenceStatus] = useState('local');
  // A safe public fallback is available immediately so selecting LYD can never
  // merely relabel an unconverted USD amount while the cloud setting loads.
  const [usdToLydRate, setUsdToLydRate] = useState(SAFE_USD_TO_LYD_FALLBACK);
  const [rateStatus, setRateStatus] = useState('fallback');
  const channel = useRef(null);
  const cloudTimer = useRef();
  const preferenceSync = useRef(null);
  const explicitCurrency = useRef(false);
  const explicitCountry = useRef(false);

  // The exchange rate is public. Keep its cooldown across preference or session changes,
  // but dispatch a single deferred recheck only to the currently active reader.
  const rateReader = useRef(null);
  const [rateRecovery] = useState(() =>
    publicReadRecovery(() => rateReader.current?.({ isRetry: true })),
  );
  useEffect(() => () => rateRecovery.stop(), [rateRecovery]);

  // One rate reader while the destination is resolving or a conversion is
  // needed. A currency change alone must not restart an in-flight quote.
  const needsRate = !(
    currency !== 'LYD' &&
    !userId &&
    countryCode &&
    countryCode !== 'LY' &&
    !isCheckoutRoute(globalThis.location?.pathname)
  );
  useEffect(() => {
    if (!needsRate) {
      setUsdToLydRate(SAFE_USD_TO_LYD_FALLBACK);
      setRateStatus('fallback');
      return undefined;
    }

    let current;
    let offline = navigator.onLine === false;
    async function refreshRate({ isRetry = false, initial = false } = {}) {
      if (rateReader.current !== refreshRate) return;
      if (offline || document.visibilityState === 'hidden' || !rateRecovery.ready()) {
        if (initial) setRateStatus('fallback');
        return;
      }
      if (initial) setRateStatus('loading');
      current?.abort();
      const request = new AbortController();
      current = request;
      const timer = setTimeout(() => {
        if (current === request) {
          current = null;
          setRateStatus('fallback');
        }
        request.abort();
      }, 8000);
      request.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
      try {
        const rate = await fetchUsdToLydRate(request.signal, (response) => {
          if (current === request && !request.signal.aborted) rateRecovery.defer(response, isRetry);
        });
        if (current !== request || request.signal.aborted) return;
        setUsdToLydRate(rate);
        setRateStatus('ready');
      } catch {
        // Keep the last confirmed rate during a temporary service outage.
        if (current === request) setRateStatus('fallback');
      } finally {
        clearTimeout(timer);
        if (current === request) current = null;
      }
    }
    const onVisible = () => void refreshRate();
    const onOnline = () => {
      offline = false;
      void refreshRate();
    };
    const onOffline = () => {
      offline = true;
      if (!current) return;
      const previous = current;
      current = null;
      previous.abort();
      setRateStatus('fallback');
    };
    rateReader.current = refreshRate;
    void refreshRate({ initial: true });
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      rateReader.current = null;
      const previous = current;
      current = null;
      previous?.abort();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [needsRate, rateRecovery]);

  useEffect(() => {
    const scope = userId || 'guest';
    function receive(message) {
      if (
        !isCurrent() ||
        message.scope !== scope ||
        !['country', 'currency'].includes(message.type)
      )
        return;
      if (
        message.type === 'currency'
          ? !isSupportedDisplayCurrency(message.payload)
          : !isSupportedCountryCode(message.payload)
      )
        return;
      const version = message.version ?? 0;
      if (
        !Number.isSafeInteger(version) ||
        version < readVersion(message.type, userId) ||
        version < versions.current[message.type] ||
        (version > 0 && version === versions.current[message.type])
      )
        return;
      versions.current[message.type] = version;
      if (message.type === 'currency') {
        explicitCurrency.current = true;
        setCurrencyState(normalizeCurrency(message.payload));
      }
      if (message.type === 'country') {
        explicitCountry.current = true;
        setCountryState(normalizeCountryCode(message.payload));
      }
    }
    function visible() {
      if (document.visibilityState !== 'visible') return;
      for (const type of ['currency', 'country']) {
        const version = readVersion(type, userId);
        if (version > versions.current[type])
          receive({
            scope,
            type,
            version,
            payload:
              type === 'country' ? readCountryPreference(userId) : readCurrencyPreference(userId),
          });
      }
    }
    channel.current = createChannel('lha-commerce', receive);
    document.addEventListener('visibilitychange', visible);
    return () => {
      channel.current?.close();
      document.removeEventListener('visibilitychange', visible);
    };
  }, [userId, isCurrent]);

  useLayoutEffect(() => {
    versions.current = {
      currency: readVersion('currency', userId),
      country: readVersion('country', userId),
    };
    explicitCurrency.current = false;
    explicitCountry.current = false;
    const sync = userId ? createPreferenceSync(userId, setPreferenceStatus) : null;
    preferenceSync.current = sync;
    const edits = sync?.pending() || {};
    setCurrencyState(edits.preferredCurrency || readCurrencyPreference(userId));
    setCountryState(edits.preferredCountry || savedDestination(userId));
    if (!sync) {
      setPreferenceStatus('local');
      return;
    }
    explicitCurrency.current = Boolean(edits.preferredCurrency);
    explicitCountry.current = Boolean(edits.preferredCountry);
    let profileRevision = 0;
    async function refresh() {
      const revision = ++profileRevision;
      if (sync.signal.aborted) return;
      if (!navigator.onLine) {
        setPreferenceStatus('offline');
        return;
      }
      try {
        if (Object.keys(sync.pending()).length) await sync.sync();
        if (sync.signal.aborted || revision !== profileRevision) return;
        const profile = await fetchProfile(userId, sync.signal);
        if (sync.signal.aborted || revision !== profileRevision) return;
        const cloudCurrency = validProfileCurrency(profile),
          cloudCountry = validProfileCountry(profile);
        if (cloudCurrency && !explicitCurrency.current) {
          setCurrencyState(cloudCurrency);
          writeCurrencyPreference(userId, cloudCurrency);
        }
        if (cloudCountry && !explicitCountry.current) {
          setCountryState(cloudCountry);
          writeCountryPreference(userId, cloudCountry);
        }
        if (!Object.keys(sync.pending()).length) setPreferenceStatus('synced');
      } catch {
        if (!sync.signal.aborted && revision === profileRevision)
          setPreferenceStatus(navigator.onLine ? 'error' : 'offline');
      }
    }
    setPreferenceStatus('syncing');
    void refresh();
    window.addEventListener('online', refresh);
    return () => {
      window.removeEventListener('online', refresh);
      clearTimeout(cloudTimer.current);
      sync.close();
      preferenceSync.current = null;
    };
  }, [userId]);

  // A country estimate belongs to this visit only. Never write it into a
  // customer's address, preference sync, or local storage.
  useEffect(() => {
    if (preferredCountry || detectedCountry) return;
    let active = true;
    let controller;
    let timeout;
    function removeListeners() {
      globalThis.removeEventListener?.('pointerdown', startGeoLookup);
      globalThis.removeEventListener?.('touchstart', startGeoLookup);
      globalThis.removeEventListener?.('keydown', startGeoLookup);
    }
    async function startGeoLookup() {
      if (!active || controller) return;
      removeListeners();
      controller = new AbortController();
      timeout = setTimeout(() => controller.abort(), 6000);
      try {
        const response = await fetch('/api/geo', { cache: 'no-store', signal: controller.signal });
        const geo = response.ok ? await response.json() : null;
        if (!active || controller.signal.aborted || !isSupportedCountryCode(geo?.country)) return;
        const detected = normalizeCountryCode(geo.country);
        setDetectedCountry(detected);
        if (
          detected === 'LY' &&
          !explicitCurrency.current &&
          !explicitCountry.current &&
          !hasCurrencyPreference(userId)
        ) {
          setCurrencyState('LYD');
        }
      } catch {
        // Keep shipping unquoted until the customer selects a destination.
      } finally {
        clearTimeout(timeout);
      }
    }
    const path = globalThis.location?.pathname;
    if (isCheckoutRoute(path) || /^\/(cart|online-training)(?:\/|$)/.test(path)) {
      // A discarded StrictMode mount must not issue a second request.
      queueMicrotask(startGeoLookup);
    } else {
      const options = { once: true, passive: true };
      globalThis.addEventListener?.('pointerdown', startGeoLookup, options);
      globalThis.addEventListener?.('touchstart', startGeoLookup, options);
      globalThis.addEventListener?.('keydown', startGeoLookup, { once: true });
    }
    return () => {
      active = false;
      removeListeners();
      clearTimeout(timeout);
      controller?.abort();
    };
  }, [userId, preferredCountry, detectedCountry]);

  const persistCloud = useCallback(
    (patch) => {
      const sync = preferenceSync.current;
      if (sync?.uid !== userId || !sync) return;
      sync.stage(patch);
      clearTimeout(cloudTimer.current);
      cloudTimer.current = setTimeout(() => sync.sync().catch(() => {}), CLOUD_DEBOUNCE_MS);
    },
    [userId],
  );

  const publish = useCallback(
    (type, value, saved) => {
      const version = Math.max(
        Date.now(),
        versions.current[type] + 1,
        readVersion(type, userId) + 1,
      );
      versions.current[type] = version;
      if (saved) safeWrite(versionKey(type, userId), version);
      channel.current?.post(type, value, { scope: userId || 'guest', version });
    },
    [userId],
  );
  const setCurrency = useCallback(
    (next) => {
      if (!isCurrent()) return;
      const valid = normalizeCurrency(next);
      explicitCurrency.current = true;
      setCurrencyState(valid);
      publish('currency', valid, writeCurrencyPreference(userId, valid));
      persistCloud({ preferredCurrency: valid });
      trackEvent('currency_changed', { currency: valid });
    },
    [userId, persistCloud, publish, isCurrent],
  );

  const setCountryCode = useCallback(
    (next) => {
      if (!isCurrent()) return;
      const valid = normalizeCountryCode(next);
      if (!valid) return;
      explicitCountry.current = true;
      setCountryState(valid);
      publish('country', valid, writeCountryPreference(userId, valid));
      persistCloud({ preferredCountry: valid });
      trackEvent('country_changed', { country_code: valid });
    },
    [userId, persistCloud, publish, isCurrent],
  );

  const convert = useCallback(
    (amount, sourceCurrency = commerceConfig.baseCurrency) => {
      if (sourceCurrency !== currency && !usdToLydRate) return null;
      return convertPrice(amount, sourceCurrency, currency, usdToLydRate);
    },
    [currency, usdToLydRate],
  );
  const format = useCallback(
    (amount, lang = 'en', sourceCurrency = commerceConfig.baseCurrency) => {
      if (sourceCurrency !== currency && !usdToLydRate)
        return lang === 'ar' ? 'السعر غير متاح' : 'Price unavailable';
      return formatMoney(
        convertPrice(amount, sourceCurrency, currency, usdToLydRate),
        currency,
        lang,
      );
    },
    [currency, usdToLydRate],
  );

  const value = useMemo(
    () => ({
      currency,
      setCurrency,
      countryCode,
      detectedCountry,
      preferredCountry,
      setCountryCode,
      preferenceStatus,
      convert,
      format,
      config: commerceConfig,
      usdToLydRate,
      rateStatus,
      rateReady: rateStatus === 'ready' || rateStatus === 'fallback',
    }),
    [
      currency,
      setCurrency,
      countryCode,
      detectedCountry,
      preferredCountry,
      setCountryCode,
      preferenceStatus,
      convert,
      format,
      usdToLydRate,
      rateStatus,
    ],
  );
  return <CommerceContext.Provider value={value}>{children}</CommerceContext.Provider>;
}

export function useCommerce() {
  const value = useContext(CommerceContext);
  if (!value) throw new Error('useCommerce must be used inside CommerceProvider');
  return value;
}
