import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { resultCount } from '../../utils/resultCount';
import { useLanguage } from '../../context/LanguageContext';
import {
  getSearchSuggestions,
  POPULAR_SEARCHES,
  searchColor,
  searchSite,
} from '../../utils/search';
import { trackEvent } from '../../utils/analytics';
import SmartImage from '../common/SmartImage';
import { catalogPrice, isUpcoming, productLink } from '../../utils/catalog';
import { useEditionSearch } from '../../hooks/useEditionSearch';
import Price from '../common/Price';
import Icon from '../icons/Icon';

import { useDialogFocus } from '../../hooks/useDialogFocus';

function Highlight({ text, query }) {
  const value = String(text || '');
  const q = String(query || '').trim();
  if (!q) return value;
  const index = value.toLocaleLowerCase().indexOf(q.toLocaleLowerCase());
  if (index < 0) return value;
  return (
    <>
      {value.slice(0, index)}
      <mark>{value.slice(index, index + q.length)}</mark>
      {value.slice(index + q.length)}
    </>
  );
}

export default function SearchOverlay({ open, onClose, triggerRef }) {
  const { t, pick, lang } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef(null);
  const dialogRef = useRef(null);
  const listId = useId();
  const { stock, catalog } = useEditionSearch(Boolean(open && query.trim()));
  const results = useMemo(() => searchSite(query, 6, {}, catalog), [query, catalog]);
  const suggestions = useMemo(() => getSearchSuggestions(query, 7, catalog), [query, catalog]);

  const replace = Boolean(location.state?.lhaSearchOverlay);
  function close(source) {
    trackEvent('search_cancel', { source });
    onClose();
  }
  useDialogFocus(open, dialogRef, () => close('escape'), {
    initial: 'input',
    trigger: triggerRef,
    restoreScroll: true,
  });
  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(-1);
    document.documentElement.classList.add('search-modal-open');
    trackEvent('search_open');
    return () => document.documentElement.classList.remove('search-modal-open');
  }, [open]);

  useEffect(() => setActiveIndex(-1), [query]);
  if (!open) return null;

  const activate = (item) => {
    trackEvent('search_suggestion_click', { type: item.type });
    navigate(
      item.type === 'product'
        ? productLink(item.item, searchColor(item.item, query)?.key)
        : item.to,
      { replace },
    );
  };
  const submit = (event) => {
    event?.preventDefault?.();
    const value = query.trim();
    if (!value) return;
    trackEvent('search_query', { language: lang });
    navigate(`/search?q=${encodeURIComponent(value)}`, { replace });
  };
  const onInputKeyDown = (event) => {
    // An IME owns arrow keys and Enter until it commits its candidate.
    // WebKit may only signal the final composition key as 229.
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (!suggestions.length) return;
    if (event.key === 'Enter' && activeIndex >= 0) {
      event.preventDefault();
      activate(suggestions[activeIndex]);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % suggestions.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => (index <= 0 ? suggestions.length - 1 : index - 1));
    }
  };
  const resultLabel = resultCount(results.total, lang);

  return (
    <div
      ref={dialogRef}
      className="search-overlay open"
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${listId}-title`}
    >
      <div className="search-overlay-inner">
        <h1 id={`${listId}-title`} className="sr-only">
          {pick({ en: 'Search Libya Hoops Academy', ar: 'البحث في أكاديمية ليبيا هوبس' })}
        </h1>
        <form className="search-mobile-head" role="search" onSubmit={submit}>
          <div className="search-input-wrap">
            <Icon name="search" />
            <input
              ref={inputRef}
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder={pick({ en: 'Search the academy', ar: 'ابحث في الأكاديمية' })}
              aria-label={t.search.placeholder}
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={Boolean(query.trim() && suggestions.length)}
              aria-controls={query.trim() && suggestions.length ? listId : undefined}
              aria-activedescendant={activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
            />
            {query && (
              <button
                type="button"
                className="search-clear"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                aria-label={pick({ en: 'Clear search', ar: 'مسح البحث' })}
              >
                <Icon name="close" size={20} />
              </button>
            )}
          </div>
          <button type="button" className="search-cancel" onClick={() => close('cancel')}>
            {pick({ en: 'Cancel', ar: 'إلغاء' })}
          </button>
        </form>
        <p className="sr-only" role="status" aria-live="polite">
          {query.trim() ? resultLabel : ''}
        </p>
        <div className="search-screen-content">
          {!query.trim() ? (
            <section aria-labelledby={`${listId}-popular`}>
              <h2 id={`${listId}-popular`}>{pick({ en: 'Explore', ar: 'اكتشف' })}</h2>
              <div className="search-chip-grid">
                {POPULAR_SEARCHES.map((item) => (
                  <Link
                    key={item.id}
                    to={item.to}
                    replace={replace}
                    onClick={() => trackEvent('search_suggestion_click', { type: 'popular' })}
                  >
                    {pick(item.query)}
                    <Icon name="arrow" size={16} />
                  </Link>
                ))}
              </div>
            </section>
          ) : (
            <>
              {suggestions.length > 0 && (
                <section className="search-suggestions" aria-labelledby={`${listId}-suggestions`}>
                  <h2 id={`${listId}-suggestions`}>
                    {pick({ en: 'Top Suggestions', ar: 'أفضل الاقتراحات' })}
                  </h2>
                  {suggestions.length > 0 && (
                    <ul
                      id={listId}
                      role="listbox"
                      aria-label={pick({ en: 'Search suggestions', ar: 'اقتراحات البحث' })}
                    >
                      {suggestions.map((item, index) => (
                        <li
                          key={item.id}
                          id={`${listId}-${index}`}
                          role="option"
                          aria-selected={activeIndex === index}
                          tabIndex={-1}
                          className={activeIndex === index ? 'active' : ''}
                          onMouseEnter={() => setActiveIndex(index)}
                          onClick={() => activate(item)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              activate(item);
                            }
                          }}
                        >
                          <span>
                            <Highlight text={pick(item.label)} query={query} />
                          </span>
                          <small>
                            {pick({
                              en:
                                {
                                  product: 'Product',
                                  category: 'Category',
                                  program: 'Program',
                                  event: 'Event',
                                  training: 'Online Training',
                                  coach: 'Coach',
                                  page: 'Page',
                                }[item.type] || 'Result',
                              ar:
                                {
                                  product: 'منتج',
                                  category: 'فئة',
                                  program: 'برنامج',
                                  event: 'فعالية',
                                  training: 'التدريب أونلاين',
                                  coach: 'مدرب',
                                  page: 'صفحة',
                                }[item.type] || 'نتيجة',
                            })}
                          </small>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
              {results.products.length > 0 && (
                <section className="search-products" aria-labelledby={`${listId}-products`}>
                  <div className="search-section-title">
                    <h2 id={`${listId}-products`}>{t.search.products}</h2>
                  </div>
                  <div className="search-product-grid">
                    {results.products.slice(0, 4).map((product) => (
                      <Link
                        key={product.id}
                        to={productLink(product, searchColor(product, query)?.key)}
                        replace={replace}
                        onClick={() => {
                          trackEvent('search_result_click', { type: 'product' });
                        }}
                      >
                        <SmartImage
                          src={searchColor(product, query)?.image || product.image}
                          alt=""
                          width="320"
                          height="320"
                        />
                        <strong>
                          <Highlight text={pick(product.name)} query={query} />
                        </strong>
                        {isUpcoming(product) ? (
                          <span>{pick({ en: 'Coming soon', ar: 'قريباً' })}</span>
                        ) : (
                          <Price
                            amount={catalogPrice(
                              product,
                              stock,
                              searchColor(product, query)?.key || product.colors[0]?.key,
                            )}
                            compareAt={product.compareAt}
                            size="sm"
                          />
                        )}
                      </Link>
                    ))}
                  </div>
                </section>
              )}
              {results.total === 0 && (
                <div className="search-empty">
                  <p>{t.search.noResults}</p>
                  <p>{t.search.noResultsHint}</p>
                </div>
              )}
              {results.total > 0 && (
                <button
                  type="button"
                  className="btn-secondary block search-view-all"
                  onClick={submit}
                >
                  {t.search.viewAllResults}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
