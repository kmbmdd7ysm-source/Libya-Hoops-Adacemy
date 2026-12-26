import { useRef, useState } from 'react';
import Icon from '../components/icons/Icon';
import { useCatalogParams } from '../hooks/useCatalogParams';
import { Link } from 'react-router-dom';
import { resultCount } from '../utils/resultCount';
import { useLanguage } from '../context/LanguageContext';
import Seo from '../components/common/Seo';
import PageHero from '../components/common/PageHero';
import ProductCard from '../components/shop/ProductCard';
import ProgramCard from '../components/programs/ProgramCard';
import EventCard from '../components/events/EventCard';
import TrainingCard from '../components/training/TrainingCard';
import CoachCard from '../components/coaches/CoachCard';
import EmptyState from '../components/common/EmptyState';
import { searchSite, searchFacets, searchColorLabels, searchColor } from '../utils/search';
import { useEditionSearch } from '../hooks/useEditionSearch';
import { withTrainingOffer } from '../services/trainingOffers';
export default function SearchPage() {
  const { t, pick, lang } = useLanguage();
  const [params, setParams] = useCatalogParams();
  const query = params.get('q') || '';
  const types = params.getAll('type');
  const colors = params.getAll('color');
  const ages = params.getAll('age');
  const filterCount = types.length + colors.length + ages.length;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterButton = useRef(null);
  const searchInput = useRef(null);
  const [pending, setPending] = useState(true);
  const { offers, catalog } = useEditionSearch(Boolean(query.trim() || filterCount), setPending);
  const R = searchSite(query, 999, { types, colors, ages }, catalog);
  // Only physical goods have colors and only on-court programs have age
  // ranges. Keep applied filters accessible even for an empty result set.
  const showAges = ages.length > 0 || R.programs.length > 0;
  const showColors = colors.length > 0 || R.products.length > 0;
  function update(mutate) {
    const next = new URLSearchParams(params);
    mutate(next);
    setParams(next, { replace: true, preventScrollReset: true });
  }
  const clearFilters = () =>
    update((next) => {
      for (const key of ['type', 'color', 'age']) next.delete(key);
    });
  const toggle = (key, value) =>
    update((next) => {
      if (next.getAll(key).includes(value)) next.delete(key, value);
      else next.append(key, value);
    });
  const L = {
    products: lang === 'ar' ? 'الملابس والمنتجات' : 'Products',
    programs: t.search.programs,
    events: t.search.events,
    training: t.search.training,
    coaches: t.search.coaches,
    pages: t.search.pages,
  };
  return (
    <>
      <Seo title={t.search.title} description={t.search.title} path="/search" noindex />
      <PageHero title={t.search.title}>
        <form
          className="search-page-form"
          onSubmit={(e) => {
            e.preventDefault();
            update((next) => (query.trim() ? next.set('q', query.trim()) : next.delete('q')));
          }}
        >
          <input
            ref={searchInput}
            type="search"
            value={query}
            onChange={(e) =>
              update((next) => (e.target.value ? next.set('q', e.target.value) : next.delete('q')))
            }
            placeholder={t.search.placeholder}
            aria-label={t.search.placeholder}
          />
          <button className="search-submit" aria-label={t.common.search}>
            <Icon name="search" size={22} />
          </button>
        </form>
      </PageHero>
      <section className="section">
        <div className="container search-layout">
          <aside className="search-facets" data-open={filtersOpen}>
            <button
              type="button"
              className="search-filter-toggle"
              ref={filterButton}
              aria-expanded={filtersOpen}
              aria-controls="search-filter-body"
              onClick={() => setFiltersOpen((value) => !value)}
            >
              <Icon name="filter" size={21} />
              {t.common.filters}
              {filterCount > 0 && <bdi>{filterCount}</bdi>}
              <Icon name={filtersOpen ? 'minus' : 'plus'} size={18} />
            </button>
            <div id="search-filter-body">
              <div className="filter-head">
                <strong>{lang === 'ar' ? 'تصفية النتائج' : 'Filter Results'}</strong>
                <button
                  type="button"
                  disabled={!types.length && !colors.length && !ages.length}
                  onClick={clearFilters}
                >
                  {t.common.clearAll}
                </button>
              </div>
              <Facet
                title={lang === 'ar' ? 'القسم' : 'Category'}
                vals={searchFacets.types}
                active={types}
                toggle={(v) => toggle('type', v)}
                labels={L}
              />
              {showAges && (
                <Facet
                  title={lang === 'ar' ? 'العمر' : 'Age'}
                  vals={searchFacets.ages}
                  labels={{ 'All ages': pick({ en: 'All ages', ar: 'كل الأعمار' }) }}
                  active={ages}
                  toggle={(v) => toggle('age', v)}
                />
              )}
              {showColors && (
                <Facet
                  title={lang === 'ar' ? 'اللون' : 'Color'}
                  vals={searchFacets.colors}
                  labels={Object.fromEntries(
                    searchFacets.colors.map((color) => [color, pick(searchColorLabels[color])]),
                  )}
                  active={colors}
                  toggle={(v) => toggle('color', v)}
                />
              )}
              <button
                type="button"
                className="search-filter-done btn-primary"
                onClick={() => {
                  setFiltersOpen(false);
                  filterButton.current?.focus();
                }}
              >
                {pick({ en: 'Show results', ar: 'عرض النتائج' })} <bdi>({R.total})</bdi>
              </button>
            </div>
          </aside>
          <div className="search-result-column">
            {!query.trim() && !types.length && !colors.length && !ages.length ? (
              <EmptyState icon="search" message={t.search.typeToSearch} />
            ) : R.total === 0 ? (
              <EmptyState
                icon="search"
                message={t.search.noResults}
                action={{
                  label: filterCount
                    ? pick({ en: 'Clear filters', ar: 'مسح الفلاتر' })
                    : pick({ en: 'Try another search', ar: 'جرّب بحث ثاني' }),
                  onClick: () => {
                    if (filterCount) clearFilters();
                    searchInput.current?.focus();
                    if (!filterCount) searchInput.current?.select();
                  },
                }}
              />
            ) : (
              <div className="search-results">
                <p className="shop-count" role="status">
                  {resultCount(R.total, lang)}
                </p>
                {R.products.length > 0 && (
                  <G title={t.search.products}>
                    <div className="product-grid">
                      {R.products.map((x) => (
                        <ProductCard
                          key={x.id}
                          product={x}
                          displayColor={searchColor(x, query, colors)?.key}
                          choices={
                            colors.length
                              ? x.colors.filter((c) => colors.includes(c.name.en))
                              : x.colors
                          }
                        />
                      ))}
                    </div>
                  </G>
                )}
                {R.programs.length > 0 && (
                  <G title={t.search.programs}>
                    <div className="card-grid card-grid--3">
                      {R.programs.map((x) => (
                        <ProgramCard key={x.id} program={x} />
                      ))}
                    </div>
                  </G>
                )}
                {R.events.length > 0 && (
                  <G title={t.search.events}>
                    <div className="card-grid card-grid--3">
                      {R.events.map((x) => (
                        <EventCard key={x.id} event={x} />
                      ))}
                    </div>
                  </G>
                )}
                {R.training.length > 0 && (
                  <G title={t.search.training}>
                    <div className="card-grid card-grid--3">
                      {R.training.map((x) => (
                        <TrainingCard
                          pending={!offers && pending}
                          key={x.id}
                          program={withTrainingOffer(x, offers)}
                        />
                      ))}
                    </div>
                  </G>
                )}
                {R.coaches.length > 0 && (
                  <G title={t.search.coaches}>
                    <div className="card-grid card-grid--4">
                      {R.coaches.map((x) => (
                        <CoachCard key={x.slug} coach={x} />
                      ))}
                    </div>
                  </G>
                )}
                {R.pages.length > 0 && (
                  <G title={t.search.pages}>
                    <ul className="search-pages">
                      {R.pages.map((x) => (
                        <li key={x.to}>
                          <Link to={x.to}>{pick(x.title)}</Link>
                        </li>
                      ))}
                    </ul>
                  </G>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
function Facet({ title, vals, active, toggle, labels = {} }) {
  return (
    <fieldset>
      <legend>{title}</legend>
      {vals.map((v) => (
        <label key={v}>
          <input type="checkbox" checked={active.includes(v)} onChange={() => toggle(v)} />
          <bdi>{labels[v] || v}</bdi>
        </label>
      ))}
    </fieldset>
  );
}
function G({ title, children }) {
  return (
    <section className="search-group">
      <h2 className="section-title">{title}</h2>
      {children}
    </section>
  );
}
