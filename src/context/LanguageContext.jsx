import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { translations } from '../data/translations';
import { STORAGE_KEYS } from '../config';

const LanguageContext = createContext(null);

const startupRoot = () => globalThis.document?.getElementById('root');

const languageKey = STORAGE_KEYS.language;
const valid = (value) => value === 'ar' || value === 'en';
function savedLanguage() {
  try {
    const value = localStorage.getItem(languageKey);
    return valid(value) ? value : '';
  } catch {
    return '';
  }
}

// A tab whose write failed may recover its own explicit choice on refresh.
// Use it only if the shared selection is unchanged since that failed write.
function preferredLanguage() {
  const saved = savedLanguage();
  try {
    const pending = sessionStorage.getItem(languageKey);
    if (pending === 'ar:' + saved) return 'ar';
    if (pending === 'en:' + saved) return 'en';
  } catch {
    // Session storage can be unavailable independently of shared storage.
  }
  return saved;
}
function clearPending() {
  try {
    sessionStorage.removeItem(languageKey);
  } catch {
    // No writable tab storage.
  }
}

export function LanguageProvider({ children }) {
  // A shared homepage can specify its reading direction without overwriting
  // another tab's preference. Only an explicit in-app choice writes storage.
  const [sharedLanguage] = useState(() => {
    if (typeof location === 'undefined' || location.pathname !== '/') return '';
    const value = new URLSearchParams(location.search).get('lang');
    return valid(value) ? value : '';
  });
  const memoryOnly = useRef(sharedLanguage ? preferredLanguage() : null);
  const [lang, setLangState] = useState(() => {
    // Match the prerendered tree even when a second tab wrote Arabic
    // between the anonymous snapshot and React starting.
    const root = startupRoot();
    if (root?.hasAttribute('data-home-hydrating') || root?.hasAttribute('data-home-language'))
      return 'en';
    return sharedLanguage || preferredLanguage() || 'en';
  });
  useLayoutEffect(() => {
    const root = startupRoot();
    const early = root?.getAttribute('data-home-language');
    root?.removeAttribute('data-home-language');
    root?.removeAttribute('data-home-hydrating');

    // Storage and page-restoration events may arrive late. Re-read the
    // current value rather than replaying event.newValue into a newer tab.
    const refresh = () => {
      const current = preferredLanguage();
      if (current && current !== memoryOnly.current) {
        memoryOnly.current = null;
        setLangState(current);
      }
    };
    const sync = (event) => {
      if (event.key !== languageKey) return;
      const current = savedLanguage();
      if (!current) return;
      if (event.newValue === current) {
        clearPending();
        memoryOnly.current = null;
      }
      refresh();
    };
    window.addEventListener('storage', sync);
    window.addEventListener('pageshow', refresh);
    if (early === 'ar') setLangState(preferredLanguage() || 'ar');
    else refresh();
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('pageshow', refresh);
    };
  }, []);

  const setLang = useCallback((next) => {
    if (!valid(next)) return;
    const previous = savedLanguage();
    memoryOnly.current = null;
    try {
      localStorage.setItem(languageKey, next);
      clearPending();
    } catch {
      try {
        sessionStorage.setItem(languageKey, next + ':' + previous);
      } catch {
        // A stale pageshow cannot annul the last choice in this document.
        memoryOnly.current = preferredLanguage();
      }
    }
    setLangState(next);
  }, []);
  const pick = useCallback(
    (value) =>
      typeof value === 'object' && value ? (value[lang] ?? value.en ?? '') : (value ?? ''),
    [lang],
  );

  useLayoutEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.body.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.getElementById('root')?.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
    const skip = document.getElementById('skip-link');
    if (skip) skip.textContent = translations[lang].a11y.skip;
  }, [lang]);

  const value = useMemo(
    () => ({
      lang,
      dir: lang === 'ar' ? 'rtl' : 'ltr',
      setLang,
      t: translations[lang],
      pick,
    }),
    [lang, pick, setLang],
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export const useLanguage = () => useContext(LanguageContext);
