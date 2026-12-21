import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { getCountryName, getLocalizedCountries, normalizeCountryCode } from '../../data/countries';
import { useLanguage } from '../../context/LanguageContext';
import Icon from '../icons/Icon';

function normalizeSearch(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLocaleLowerCase()
    .trim();
}

export default function CountrySelect({
  value,
  onChange,
  id,
  name = 'country',
  required = false,
  disabled = false,
  'aria-describedby': describedBy,
}) {
  const { lang, pick, t } = useLanguage();
  const generatedId = useId();
  const controlId = id || `country-${generatedId}`;
  const searchId = `${controlId}-search`;
  const listboxId = `${controlId}-listbox`;
  const options = useMemo(() => getLocalizedCountries(lang), [lang]);
  const selectedCode = normalizeCountryCode(value);
  const selected = options.find((country) => country.code === selectedCode);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const inputRef = useRef(null);
  const optionRefs = useRef([]);

  const filtered = useMemo(() => {
    const term = normalizeSearch(query);
    if (!term) return options;
    return options
      .map((country) => {
        const candidates = [
          country.name,
          getCountryName(country.code, 'en'),
          getCountryName(country.code, 'ar'),
          country.code,
        ].map(normalizeSearch);
        const exactCode = normalizeSearch(country.code) === term;
        const startsWith = candidates.some((candidate) => candidate.startsWith(term));
        const includes = candidates.some((candidate) => candidate.includes(term));
        return { country, rank: exactCode ? 0 : startsWith ? 1 : includes ? 2 : 3 };
      })
      .filter(({ rank }) => rank < 3)
      .sort((a, b) => a.rank - b.rank)
      .map(({ country }) => country);
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    const selectedIndex = filtered.findIndex((country) => country.code === selectedCode);
    setActiveIndex(!query && selectedIndex >= 0 ? selectedIndex : 0);
    inputRef.current?.focus();
  }, [open, selectedCode, filtered, query]);

  useEffect(() => {
    let lastX;
    let lastY;
    const onMouseMove = (event) => {
      // WebKit may retarget mousemove after scrolling the list beneath a stationary pointer.
      if (event.clientX === lastX && event.clientY === lastY) return;
      lastX = event.clientX;
      lastY = event.clientY;
      if (!rootRef.current?.contains(event.target)) return;
      const option = event.target.closest?.('[role="option"]');
      if (!option) return;
      const index = optionRefs.current.indexOf(option);
      if (index >= 0) setActiveIndex(index);
    };
    document.addEventListener('mousemove', onMouseMove);
    return () => document.removeEventListener('mousemove', onMouseMove);
  }, []);

  const close = (restoreFocus = true) => {
    setOpen(false);
    setQuery('');
    if (restoreFocus) triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) close(false);
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    const option = optionRefs.current[activeIndex];
    if (!open || !option) return;
    const list = option.parentElement;
    const bounds = list.getBoundingClientRect();
    const row = option.getBoundingClientRect();
    if (row.top < bounds.top) list.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom;
  }, [activeIndex, open, query]);

  const choose = (country) => {
    onChange(country.code);
    close();
  };

  const onSearchKeyDown = (event) => {
    if (event.isComposing || event.nativeEvent.isComposing) return;
    if (!filtered.length) {
      if (event.key === 'Enter') event.preventDefault();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % filtered.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + filtered.length) % filtered.length);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(filtered.length - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(filtered[activeIndex] || filtered[0]);
    }
  };

  return (
    <div
      className="country-combobox"
      ref={rootRef}
      onBlur={(event) => {
        if (open && !event.currentTarget.contains(event.relatedTarget)) close(false);
      }}
    >
      <input type="hidden" name={name} value={selectedCode} required={required} />
      <button
        ref={triggerRef}
        id={controlId}
        type="button"
        className="country-combobox__trigger"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? controlId + '-dialog' : undefined}
        aria-describedby={describedBy}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span>{selected?.name || pick({ en: 'Select country', ar: 'اختر البلد' })}</span>
        <span className="country-combobox__code" aria-hidden="true">
          {selectedCode}
        </span>
        <Icon name="chevron" size={18} />
      </button>

      {open && (
        <div
          id={controlId + '-dialog'}
          className="country-combobox__popover"
          role="dialog"
          aria-label={pick({ en: 'Select country', ar: 'اختر الدولة' })}
        >
          <div className="country-search-row">
            <label className="country-combobox__search" htmlFor={searchId}>
              <span className="sr-only">
                {pick({ en: 'Search countries', ar: 'ابحث عن دولة' })}
              </span>
              <input
                ref={inputRef}
                id={searchId}
                role="combobox"
                aria-autocomplete="list"
                aria-expanded="true"
                aria-controls={listboxId}
                aria-activedescendant={
                  filtered[activeIndex]
                    ? `${controlId}-option-${filtered[activeIndex].code}`
                    : undefined
                }
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={onSearchKeyDown}
                placeholder={pick({
                  en: 'Search by country or code',
                  ar: 'ابحث باسم الدولة أو الرمز',
                })}
                autoComplete="off"
              />
            </label>
            <button
              className="country-close"
              type="button"
              aria-label={t.common.close}
              onClick={() => close()}
            >
              <Icon name="close" size={20} />
            </button>
          </div>
          <p className="sr-only" aria-live="polite">
            {filtered.length
              ? pick({
                  en: `${filtered.length} countries found`,
                  ar: `تم العثور على ${filtered.length} دولة`,
                })
              : pick({ en: 'No countries found', ar: 'لم يتم العثور على دول' })}
          </p>
          <ul id={listboxId} role="listbox" className="country-combobox__list">
            {filtered.map((country, index) => (
              <li
                key={country.code}
                id={`${controlId}-option-${country.code}`}
                ref={(node) => {
                  optionRefs.current[index] = node;
                }}
                role="option"
                aria-selected={country.code === selectedCode}
                tabIndex={-1}
                className={index === activeIndex ? 'is-active' : undefined}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(country)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') choose(country);
                }}
              >
                <span>{country.name}</span>
                <span className="country-option-end">
                  {country.code === selectedCode && <Icon name="check" size={16} />}
                  <bdi dir="ltr">{country.code}</bdi>
                </span>
              </li>
            ))}
          </ul>
          {!filtered.length && (
            <div className="country-combobox__empty">
              {pick({ en: 'No matching countries', ar: 'لا توجد دول مطابقة' })}
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
              >
                {pick({ en: 'Clear search', ar: 'مسح البحث' })}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
