import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { translations } from '../data/translations';
import { STORAGE_KEYS } from '../config';

const LanguageContext = createContext(null);

const startupRoot = () => globalThis.document?.getElementById('root');

export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState(() => {
    // The first hydration must match the English template even when the
    // visitor has already selected Arabic during the script download.
    if (startupRoot()?.hasAttribute('data-home-language')) return 'en';
    try {
      return localStorage.getItem(STORAGE_KEYS.language) === 'ar' ? 'ar' : 'en';
    } catch {
      return 'en';
    }
  });
  useEffect(() => {
    const root = startupRoot();
    if (root?.getAttribute('data-home-language') !== 'ar') return;
    root.removeAttribute('data-home-language');
    try {
      // Another tab may have made a more recent, explicit choice.
      if (localStorage.getItem(STORAGE_KEYS.language) === 'en') return;
    } catch {
      // The in-memory selection remains available with storage disabled.
    }
    setLangState('ar');
  }, []);
  // Mounting a tab must not overwrite a choice made by another tab.
  // Persist only explicit selections, before a navigation can interrupt effects.
  const setLang = useCallback((value) => {
    const next = value === 'ar' ? 'ar' : 'en';
    try {
      localStorage.setItem(STORAGE_KEYS.language, next);
    } catch {
      // Use this session’s language.
    }
    setLangState(next);
  }, []);
  const pick = useCallback(
    (value) =>
      typeof value === 'object' && value ? (value[lang] ?? value.en ?? '') : (value ?? ''),
    [lang],
  );

  useEffect(() => {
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
