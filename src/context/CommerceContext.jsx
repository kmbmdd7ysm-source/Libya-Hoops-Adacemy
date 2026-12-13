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
  hasCountryPreference,
  hasCurrencyPreference,
  normalizeCurrency,
  readCountryPreference,
  readCurrencyPreference,
  writeCountryPreference,
  writeCurrencyPreference,
} from '../services/commercePreferences';
import { createPreferenceSync } from '../services/sync/commercePreferenceSync';
import { fetchProfile } from '../services/sync/cloudState';
import { createChannel } from '../services/sync/storage';
import { trackEvent } from '../utils/analytics';
import { useAuth } from './AuthContext';

const CommerceContext = createContext(null);
const CLOUD_DEBOUNCE_MS = 800;
const SAFE_USD_TO_LYD_FALLBACK = 9;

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
  const [currency, setCurrencyState] = useState(() => readCurrencyPreference(null));
  const [countryCode, setCountryState] = useState(() => readCountryPreference(null));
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

  useEffect(() => {
    // USD visitors already have every amount they need. Avoid booting the
    // cloud client on the anonymous home page; fetch the authoritative rate
    // only when LYD is actually selected or an authenticated profile needs it.
    if (
      currency !== 'LYD' &&
      !userId &&
      countryCode !== 'LY' &&
      !/^\/checkout(?:\/|$)/.test(globalThis.location?.pathname || '')
    ) {
      setUsdToLydRate(SAFE_USD_TO_LYD_FALLBACK);
      setRateStatus('fallback');
      return undefined;
    }

    let current;
    async function refreshRate() {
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
        const rate = await fetchUsdToLydRate(request.signal);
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
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshRate();
    };
    setRateStatus('loading');
    void refreshRate();
    window.addEventListener('online', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      const previous = current;
      current = null;
      previous?.abort();
      window.removeEventListener('online', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [currency, userId, countryCode]);

  useEffect(() => {
    channel.current = createChannel('lha-commerce', (message) => {
      if (message.scope !== (userId || 'guest')) return;
      if (message.type === 'currency') {
        explicitCurrency.current = true;
        setCurrencyState(normalizeCurrency(message.payload));
      }
      if (message.type === 'country') {
        explicitCountry.current = true;
        setCountryState(normalizeCountryCode(message.payload));
      }
    });
    return () => channel.current?.close();
  }, [userId]);

  useLayoutEffect(() => {
    explicitCurrency.current = false;
    explicitCountry.current = false;
    const sync = userId ? createPreferenceSync(userId, setPreferenceStatus) : null;
    preferenceSync.current = sync;
    const edits = sync?.pending() || {};
    setCurrencyState(edits.preferredCurrency || readCurrencyPreference(userId));
    setCountryState(edits.preferredCountry || readCountryPreference(userId));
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

  useEffect(() => {
    // Geo defaults apply only before the visitor has made an explicit choice.
    if (hasCountryPreference(userId) || hasCurrencyPreference(userId)) return undefined;
    let active = true;
    let started = false;
    let controller;

    const removeListeners = () => {
      globalThis.removeEventListener?.('pointerdown', startGeoLookup);
      globalThis.removeEventListener?.('touchstart', startGeoLookup);
      globalThis.removeEventListener?.('keydown', startGeoLookup);
    };

    function startGeoLookup() {
      if (started || !active) return;
      started = true;
      removeListeners();
      controller = new AbortController();
      fetch('/api/geo', { cache: 'no-store', signal: controller.signal })
        .then((response) => (response.ok ? response.json() : null))
        .then((geo) => {
          if (
            !active ||
            geo?.country !== 'LY' ||
            explicitCurrency.current ||
            explicitCountry.current ||
            hasCountryPreference(userId) ||
            hasCurrencyPreference(userId)
          )
            return;
          setCountryState('LY');
          setCurrencyState('LYD');
          writeCountryPreference(userId, 'LY');
          writeCurrencyPreference(userId, 'LYD');
        })
        .catch(() => {});
    }

    const needsImmediateGeo = /^\/checkout(?:\/|$)/.test(globalThis.location?.pathname || '');
    if (needsImmediateGeo) {
      startGeoLookup();
    } else {
      const options = { once: true, passive: true };
      globalThis.addEventListener?.('pointerdown', startGeoLookup, options);
      globalThis.addEventListener?.('touchstart', startGeoLookup, options);
      globalThis.addEventListener?.('keydown', startGeoLookup, { once: true });
    }

    return () => {
      active = false;
      removeListeners();
      controller?.abort();
    };
  }, [userId]);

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

  const setCurrency = useCallback(
    (next) => {
      const valid = normalizeCurrency(next);
      explicitCurrency.current = true;
      setCurrencyState(valid);
      writeCurrencyPreference(userId, valid);
      channel.current?.post('currency', valid, { scope: userId || 'guest', version: Date.now() });
      persistCloud({ preferredCurrency: valid });
      trackEvent('currency_changed', { currency: valid });
    },
    [userId, persistCloud],
  );

  const setCountryCode = useCallback(
    (next) => {
      const valid = normalizeCountryCode(next);
      explicitCountry.current = true;
      setCountryState(valid);
      writeCountryPreference(userId, valid);
      channel.current?.post('country', valid, { scope: userId || 'guest', version: Date.now() });
      persistCloud({ preferredCountry: valid });
      trackEvent('country_changed', { country_code: valid });
    },
    [userId, persistCloud],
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
