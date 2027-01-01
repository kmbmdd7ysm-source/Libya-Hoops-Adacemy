import { useCatalogParams } from '../hooks/useCatalogParams';
import { useLayoutEffect, useMemo, useState, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useParams, useNavigate } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import Seo from '../components/common/Seo';
import { collectionSchema } from '../components/common/structuredData';
import ReleaseHero from '../components/academy/ReleaseHero';
import { collectionArtwork, collectionDescription, releaseCopy } from '../data/sectionReleases';
import { collectionState, matchesCollection, isUpcoming } from '../data/collectionState';
import NotFoundPage from './NotFoundPage';
import PageHero from '../components/common/PageHero';
import Breadcrumbs from '../components/common/Breadcrumbs';
import Filters from '../components/shop/Filters';
import SortSelect, { SORT_OPTIONS, sortLabels } from '../components/shop/SortSelect';
import ProductCard from '../components/shop/ProductCard';
import EmptyState from '../components/common/EmptyState';
import { storeCatalog } from '../utils/storeCatalog';
import { categories, getCategory, getSubcategory } from '../data/categories';
import { allSizes, allColors } from '../data/products';
import { ColorDot, sizeLabel } from '../components/shop/VariantSelector';
import Icon from '../components/icons/Icon';

import { useCommerce } from '../context/CommerceContext';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { stockOf, useCatalogInventory } from '../hooks/useCatalogInventory';
import { convertPrice, formatMoney } from '../services/money';
import { resultCount } from '../utils/resultCount';
import { catalogCards } from '../utils/catalog';
import { browseTiles, rotationId } from '../utils/productRotation';
import { breadcrumbSchema } from '../utils/breadcrumbSchema';

const validBound = (raw) => (raw && Number.isFinite(Number(raw)) && Number(raw) >= 0 ? raw : '');

// Combine equivalent colourways only after filtering on individual SKUs.
// A single-model collection can show each photo side by side. Different
// quotes also stay separate so a price sort always represents the shown SKU.
function displayCards(filters, sort, pick, stock, filterPrice, singleModel, visit) {
  const cards = catalogCards(storeCatalog(stock), filters, sort, pick, stock, filterPrice);
  const groups = new Map();
  for (const { product, color, choices, price } of cards) {
    const key = product.id + ':' + (singleModel ? color : price);
    const choice = choices.find((item) => item.key === color);
    const variant = product.variants.find((v) => v.color === color && v.size === choice.quoteSize);
    const rank = isUpcoming(product) ? 2 : stockOf(variant, stock) > 0 ? 0 : 1;
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { product, color, choices: [choice], rank });
    } else {
      group.choices.push(choice);
      if (rank < group.rank) Object.assign(group, { color, rank });
    }
  }
  const tiles = [...groups.values()];
  if (sort !== 'featured') return tiles;
  if (filters.q.trim()) return tiles.sort((a, b) => a.rank - b.rank);
  return browseTiles(tiles, visit);
}

const batch = 12;

export default function ShopPage() {
  const { category, subcategory } = useParams();
  const [params, setParams] = useCatalogParams();
  const navigate = useNavigate();
  const { t, pick, lang } = useLanguage();
  const { currency, usdToLydRate } = useCommerce();
  const hasRange = params.has('min') || params.has('max');
  const priceCurrency = hasRange
    ? params.get('priceCurrency') === 'LYD'
      ? 'LYD'
      : 'USD'
    : currency;
  const formatBound = (value) => formatMoney(Number(value), priceCurrency, lang);
  const preset = (value) =>
    priceCurrency === 'LYD' && usdToLydRate
      ? convertPrice(value, 'USD', 'LYD', usdToLydRate)
      : value;
  const filterPrice = useCallback(
    (value) =>
      priceCurrency === 'USD'
        ? value
        : usdToLydRate
          ? convertPrice(value, 'USD', 'LYD', usdToLydRate)
          : null,
    [priceCurrency, usdToLydRate],
  );
  const stock = useCatalogInventory();
  const products = storeCatalog(stock);
  const location = useLocation();
  const visit = location.state?.browseKey ?? location.key;
  const limit =
    location.state?.rotationId === rotationId ? (location.state.browseLimit ?? batch) : batch;
  function loadMore() {
    const { pathname, search, hash } = location;
    navigate(
      { pathname, search, hash },
      {
        replace: true,
        preventScrollReset: true,
        state: { ...location.state, browseKey: visit, rotationId, browseLimit: limit + batch },
      },
    );
  }
  const mobileOpen = location.state?.catalogSheet === 'filter';
  const [mobileGroup, setMobileGroup] = useState('');
  const [mobileDraft, setMobileDraft] = useState(null);
  const sortOpen = location.state?.catalogSheet === 'sort';
  const filterTriggerRef = useRef(null);
  const sortTriggerRef = useRef(null);
  const filterPanelRef = useRef(null);
  const sortPanelRef = useRef(null);

  const subcategoryNav = useRef(null);
  useLayoutEffect(() => {
    const nav = subcategoryNav.current;
    const active = nav?.querySelector('[aria-current]');
    if (!active || nav.scrollWidth <= nav.clientWidth) return;
    // Reveal the current tab without moving the restored document position.
    const tab = active.getBoundingClientRect();
    const list = nav.getBoundingClientRect();
    nav.scrollLeft += (tab.left + tab.right - list.left - list.right) / 2;
  }, [lang, category, subcategory]);

  const groupTriggerRef = useRef(null);
  useLayoutEffect(() => {
    if (!mobileOpen) return;
    if (mobileGroup) filterPanelRef.current?.querySelector('.sheet-back')?.focus();
    else if (groupTriggerRef.current) {
      filterPanelRef.current
        ?.querySelector('[data-group="' + groupTriggerRef.current + '"]')
        ?.focus();
    }
  }, [mobileGroup, mobileOpen]);

  const cat = category ? getCategory(category) : null;
  const sub = cat && subcategory ? getSubcategory(category, subcategory) : null;

  // Filter state is derived from the URL so direct links + refresh work.
  const filters = useMemo(
    () => ({
      category: category || '',
      subcategory: subcategory || '',
      sizes: params.getAll('size'),
      colors: params.getAll('color'),
      priceMin: validBound(params.get('min')),
      priceMax: validBound(params.get('max')),
      inStock: params.get('instock') === '1',
      newOnly: params.get('new') === '1' || params.get('filter') === 'new',
      bestOnly: params.get('best') === '1' || params.get('filter') === 'best',
      collection: params.get('filter') || '',
      q: params.get('q') || '',
    }),
    [category, subcategory, params],
  );

  const collectionProducts = products.filter((item) =>
    matchesCollection(item, category, subcategory),
  );
  const singleModel = collectionProducts.length === 1;
  const sizes = [...new Set([...allSizes, ...collectionProducts.flatMap((p) => p.sizes)])].filter(
    (size) => collectionProducts.some((item) => item.sizes.includes(size)),
  );
  const colors = [
    ...new Map(
      [...allColors, ...collectionProducts.flatMap((p) => p.colors)].map((c) => [c.key, c]),
    ).values(),
  ].filter(({ key }) =>
    collectionProducts.some((item) => item.colors.some((color) => color.key === key)),
  );
  const sort = SORT_OPTIONS.includes(params.get('sort')) ? params.get('sort') : 'featured';

  const labels = sortLabels(t.shop);
  const closeSheets = () => navigate(-1);
  useDialogFocus(mobileOpen, filterPanelRef, closeSheets, { trigger: filterTriggerRef });
  useDialogFocus(sortOpen, sortPanelRef, closeSheets, { trigger: sortTriggerRef });
  function openSheet(kind, group = '') {
    groupTriggerRef.current = null;
    setMobileDraft({});
    setMobileGroup(group);
    navigate(location.pathname + location.search, {
      state: { ...location.state, browseKey: visit, catalogSheet: kind },
      preventScrollReset: true,
    });
  }

  const updateParams = useCallback(
    (mutate) => {
      const next = new URLSearchParams(params);
      mutate(next);
      if (!next.has('min') && !next.has('max')) next.delete('priceCurrency');
      setParams(next, { replace: true, preventScrollReset: true, state: { browseKey: visit } });
    },
    [params, setParams, visit],
  );

  const onChange = useCallback(
    (patch) => {
      // Category / subcategory change the path segment, not the query.
      if ('category' in patch || 'subcategory' in patch) {
        const nextCat = 'category' in patch ? patch.category : filters.category;
        const nextSub =
          'subcategory' in patch
            ? patch.subcategory
            : 'category' in patch
              ? ''
              : filters.subcategory;
        const qs = new URLSearchParams(params);
        let path = '/shop';
        if (nextCat) path += `/${nextCat}`;
        if (nextCat && nextSub) path += `/${nextSub}`;
        const q = qs.toString();
        navigate(q ? `${path}?${q}` : path);
        return;
      }
      updateParams((p) => {
        Object.entries(patch).forEach(([k, v]) => {
          if (k === 'reset') {
            p.delete('filter');
            p.delete('q');
          } else if (k === 'sizes' || k === 'colors') {
            const key = k === 'sizes' ? 'size' : 'color';
            p.delete(key);
            v.forEach((val) => p.append(key, val));
          } else if (k === 'priceMin') {
            validBound(v) ? p.set('min', v) : p.delete('min');
            if (v && priceCurrency === 'LYD') p.set('priceCurrency', 'LYD');
          } else if (k === 'priceMax') {
            validBound(v) ? p.set('max', v) : p.delete('max');
            if (v && priceCurrency === 'LYD') p.set('priceCurrency', 'LYD');
          } else if (k === 'inStock') {
            v ? p.set('instock', '1') : p.delete('instock');
          } else if (k === 'newOnly') {
            if (p.get('filter') === 'new') p.delete('filter');
            v ? p.set('new', '1') : p.delete('new');
          } else if (k === 'bestOnly') {
            if (p.get('filter') === 'best') p.delete('filter');
            v ? p.set('best', '1') : p.delete('best');
          }
        });
      });
    },
    [filters, params, navigate, updateParams, priceCurrency],
  );

  const filterKeys = ['size', 'color', 'min', 'max', 'new', 'best', 'instock', 'q', 'filter'];
  const onClear = () => updateParams((next) => filterKeys.forEach((key) => next.delete(key)));
  const filtered = useMemo(
    () => displayCards(filters, sort, pick, stock, filterPrice, singleModel, visit),
    [filters, sort, pick, stock, filterPrice, singleModel, visit],
  );
  const visible = sort === 'featured' && !filters.q.trim() ? filtered.slice(0, limit) : filtered;
  const showNew = filtered.some(({ product }) => !product.newArrival);
  const mobilePreviewFilters = { ...filters, ...mobileDraft };
  const mobilePreviewCount = mobileOpen
    ? displayCards(mobilePreviewFilters, sort, pick, stock, filterPrice, singleModel, visit).length
    : 0;
  const collections = new Map([
    ['new', t.nav.newArrivals],
    ['best', t.nav.bestSellers],
    ['essentials', t.nav.essentials],
    ['training', t.nav.trainingGear],
  ]);
  const chips = [...params]
    .filter(
      ([key, value], index, entries) =>
        filterKeys.includes(key) &&
        value &&
        entries.findIndex(([k, v]) => k === key && v === value) === index &&
        (!['new', 'best', 'instock'].includes(key) || value === '1') &&
        (!['min', 'max'].includes(key) || validBound(value)),
    )
    .map(([key, value]) => {
      const labels = {
        size: sizeLabel(value, pick),
        color: pick(colors.find((c) => c.key === value)?.name) || value,
        min: t.shop.min,
        max: t.shop.max,
        filter: collections.get(value) || value,
        new: t.shop.newOnly,
        best: t.shop.bestOnly,
        instock: t.shop.inStock,
        q: value,
      };
      const label = ['min', 'max'].includes(key)
        ? `${labels[key]} ${formatBound(value)}`
        : labels[key];
      return { key, value, label };
    });
  const collectionTitle =
    collections.get(filters.collection) ||
    (filters.bestOnly ? t.nav.bestSellers : filters.newOnly && t.nav.newArrivals);
  const heading = sub ? pick(sub.name) : cat ? pick(cat.name) : collectionTitle || t.shop.allTitle;
  const emptyBest = filters.bestOnly && !products.some((item) => item.bestSeller);
  const path = sub ? `/shop/${category}/${subcategory}` : cat ? `/shop/${category}` : '/shop';

  /** @type {{ label: string, to?: string }[]} */
  const crumbs = [{ label: t.nav.shop, to: '/shop' }];
  if (cat)
    crumbs.push(
      sub ? { label: pick(cat.name), to: `/shop/${category}` } : { label: pick(cat.name) },
    );
  if (sub) crumbs.push({ label: pick(sub.name) });

  const jsonLd = [collectionSchema(heading, path), breadcrumbSchema(t.nav.home, crumbs)];

  if ((category && !cat) || (subcategory && !sub)) return <NotFoundPage />;
  const state = sub || cat ? collectionState(category, subcategory, products) : 'open';
  const releaseDescription =
    state === 'empty' ? releaseCopy.emptyCollection : releaseCopy.previewCollection;
  const collectionArt = collectionArtwork(category, subcategory, state);
  const parentLink = sub ? `/shop/${category}` : '/shop';
  const parentLabel = sub
    ? pick({ en: `Explore ${cat.name.en.toLowerCase()}`, ar: `تصفّح جميع ${cat.name.ar}` })
    : t.nav.shop;
  const releaseHeader = state !== 'open' && (
    <ReleaseHero
      art={collectionArt}
      title={heading}
      description={releaseDescription}
      primary={
        state === 'empty'
          ? { to: parentLink, label: parentLabel }
          : {
              to: '#collection-products',
              label: { en: 'Preview the pieces', ar: 'استعرض المنتجات' },
            }
      }
      secondary={
        state === 'empty'
          ? { to: '/online-training', label: t.nav.onlineTraining }
          : { to: parentLink, label: parentLabel }
      }
    />
  );
  return (
    <>
      <Seo
        title={heading}
        description={collectionDescription(cat, sub, state, pick, t.shop.sub)}
        image={releaseHeader ? collectionArt.src : sub?.image || cat?.image}
        path={path}
        jsonLd={jsonLd}
      />
      <div className="collection-heading">
        {releaseHeader || (
          <PageHero
            title={heading}
            image={
              sub
                ? undefined
                : category === 'accessories'
                  ? collectionArt.src
                  : '/images/categories/clothing-hero-player.webp'
            }
            position={category === 'accessories' ? collectionArt.focus : 'center 25%'}
          />
        )}
        <div className="container">
          <Breadcrumbs items={crumbs} />
        </div>
      </div>

      {state !== 'empty' && (
        <section
          className="section shop-layout"
          id="collection-products"
          tabIndex={-1}
          aria-label={heading}
        >
          <div className="container shop-grid">
            <aside className="shop-sidebar">
              <Filters
                currency={priceCurrency}
                sizes={sizes}
                colors={colors}
                count={chips.length}
                filters={filters}
                onChange={onChange}
                onClear={onClear}
              />
            </aside>

            <div className="shop-main">
              <nav
                className="shop-category-scroll"
                aria-label={pick({ en: 'Shop categories', ar: 'فئات المتجر' })}
              >
                <button
                  type="button"
                  className={!filters.category ? 'active' : ''}
                  aria-current={!filters.category ? 'page' : undefined}
                  onClick={() => onChange({ category: '' })}
                >
                  {t.common.all}
                </button>
                {categories.map((item) => (
                  <button
                    key={item.slug}
                    type="button"
                    className={filters.category === item.slug ? 'active' : ''}
                    aria-current={filters.category === item.slug ? 'page' : undefined}
                    onClick={() => onChange({ category: item.slug })}
                  >
                    {pick(item.name)}
                  </button>
                ))}
              </nav>
              {cat && (
                <nav
                  className="shop-subcategory-scroll"
                  ref={subcategoryNav}
                  aria-label={pick({
                    en: `${pick(cat.name)} subcategories`,
                    ar: `فئات ${pick(cat.name)}`,
                  })}
                >
                  <button
                    type="button"
                    className={!filters.subcategory ? 'active' : ''}
                    aria-current={!filters.subcategory ? 'page' : undefined}
                    onClick={() => onChange({ subcategory: '' })}
                  >
                    {pick({ en: `All ${pick(cat.name)}`, ar: `كل ${pick(cat.name)}` })}
                  </button>
                  {cat.subcategories.map((item) => (
                    <button
                      key={item.slug}
                      type="button"
                      className={filters.subcategory === item.slug ? 'active' : ''}
                      aria-current={filters.subcategory === item.slug ? 'page' : undefined}
                      onClick={() => onChange({ subcategory: item.slug })}
                    >
                      {pick(item.name)}
                    </button>
                  ))}
                </nav>
              )}
              <div className="shop-toolbar">
                <p className="shop-count" role="status">
                  {resultCount(filtered.length, lang)}
                </p>
                <div className="mobile-filter-pills" aria-label={t.common.filters}>
                  <button
                    type="button"
                    className="shop-filter-btn"
                    aria-haspopup="dialog"
                    onClick={(event) => {
                      filterTriggerRef.current = event.currentTarget;
                      openSheet('filter', '');
                    }}
                  >
                    <Icon name="filter" /> {t.common.filters}
                    {chips.length > 0 && <b>{chips.length}</b>}
                  </button>
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    title={labels[sort]}
                    onClick={(event) => {
                      sortTriggerRef.current = event.currentTarget;
                      openSheet('sort');
                    }}
                  >
                    <Icon name="sort" size={18} /> {t.shop.sortBy}
                    {sort !== 'featured' && <Icon name="check" size={16} />}
                  </button>
                </div>
                <SortSelect
                  value={sort}
                  onChange={(v) =>
                    updateParams((p) => (v === 'featured' ? p.delete('sort') : p.set('sort', v)))
                  }
                />
              </div>

              {chips.length > 0 && (
                <div className="catalog-applied">
                  {chips.map(({ key, value, label }) => (
                    <button
                      type="button"
                      key={`${key}-${value}`}
                      aria-label={pick({ en: `Remove ${label}`, ar: `إزالة ${label}` })}
                      onClick={() => updateParams((next) => next.delete(key, value))}
                    >
                      <bdi>{label}</bdi>
                      <Icon name="close" size={18} />
                    </button>
                  ))}
                </div>
              )}
              {filtered.length > 0 ? (
                <>
                  <div className="product-grid" id="shop-products">
                    {visible.map(({ product, color, choices }, i) => (
                      <ProductCard
                        key={`${product.id}-${color}`}
                        product={product}
                        displayColor={color}
                        choices={choices}
                        preferredSize={filters.sizes.length === 1 ? filters.sizes[0] : ''}
                        showNew={showNew}
                        eager={i < 4}
                      />
                    ))}
                  </div>
                  {visible.length < filtered.length && (
                    <div className="catalog-more">
                      <button
                        type="button"
                        className="btn-secondary"
                        aria-controls="shop-products"
                        onClick={loadMore}
                      >
                        {t.common.loadMore}
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <EmptyState
                  icon="filter"
                  message={
                    emptyBest
                      ? pick({
                          en: 'No best sellers yet',
                          ar: 'لا توجد منتجات ضمن الأكثر مبيعًا بعد',
                        })
                      : t.shop.empty
                  }
                  action={
                    chips.length
                      ? { label: t.common.clearAll, onClick: onClear }
                      : { label: t.nav.shop, onClick: () => navigate('/shop') }
                  }
                />
              )}
            </div>
          </div>
        </section>
      )}

      {/* Mobile filters drawer is portalled to body so transformed page ancestors cannot hide it. */}
      {mobileOpen &&
        createPortal(
          <div
            className={`filters-drawer${mobileOpen ? ' open' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-label={t.common.filters}
            hidden={!mobileOpen}
          >
            <div className="filters-drawer-backdrop" onClick={() => closeSheets()} />
            <div ref={filterPanelRef} className="filters-drawer-panel mobile-filter-sheet">
              <div className="filters-drawer-head">
                {mobileGroup && (
                  <button
                    type="button"
                    className="sheet-back"
                    onClick={() => setMobileGroup('')}
                    aria-label={pick({ en: 'Back', ar: 'رجوع' })}
                  >
                    <Icon name="back" />
                  </button>
                )}
                <h2>
                  {mobileGroup
                    ? {
                        size: t.shop.sizeFilter,
                        color: t.shop.colorFilter,
                        price: t.shop.priceRange,
                        availability: t.shop.availability,
                      }[mobileGroup]
                    : t.common.filters}
                </h2>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => {
                    closeSheets();
                  }}
                  aria-label={t.common.close}
                >
                  <Icon name="close" />
                </button>
              </div>
              {!mobileGroup && (
                <div className="filter-group-list">
                  {[
                    ...(mobilePreviewFilters.category === 'accessories'
                      ? []
                      : [
                          [
                            'size',
                            t.shop.sizeFilter,
                            mobilePreviewFilters.sizes
                              .map((s) => sizeLabel(s, pick))
                              .join(lang === 'ar' ? '، ' : ', '),
                          ],
                        ]),
                    [
                      'color',
                      t.shop.colorFilter,
                      mobilePreviewFilters.colors
                        .map((key) => pick(colors.find((c) => c.key === key)?.name))
                        .filter(Boolean)
                        .join(lang === 'ar' ? '، ' : ', '),
                    ],
                    [
                      'price',
                      t.shop.priceRange,
                      mobilePreviewFilters.priceMin || mobilePreviewFilters.priceMax
                        ? `${formatBound(mobilePreviewFilters.priceMin)} – ${mobilePreviewFilters.priceMax ? formatBound(mobilePreviewFilters.priceMax) : '∞'}`
                        : '',
                    ],
                    [
                      'availability',
                      t.shop.availability,
                      [
                        mobilePreviewFilters.inStock && t.shop.inStock,
                        mobilePreviewFilters.newOnly && t.shop.newOnly,
                        mobilePreviewFilters.bestOnly && t.shop.bestOnly,
                      ]
                        .filter(Boolean)
                        .join(lang === 'ar' ? '، ' : ', '),
                    ],
                  ].map(([key, label, summary]) => (
                    <button
                      key={key}
                      data-group={key}
                      type="button"
                      onClick={() => {
                        groupTriggerRef.current = key;
                        setMobileGroup(key);
                      }}
                    >
                      <span>
                        <strong>{label}</strong>
                        {summary && <small>{summary}</small>}
                      </span>
                      <Icon name="chevron" className="chevron-side" />
                    </button>
                  ))}
                </div>
              )}
              {mobileGroup === 'size' && (
                <div className="sheet-option-grid">
                  {sizes.map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={mobilePreviewFilters.sizes.includes(value) ? 'selected' : ''}
                      aria-pressed={mobilePreviewFilters.sizes.includes(value)}
                      onClick={() => {
                        const next = new Set(mobilePreviewFilters.sizes);
                        next.has(value) ? next.delete(value) : next.add(value);
                        setMobileDraft((draft) => ({ ...draft, sizes: [...next] }));
                      }}
                    >
                      {sizeLabel(value, pick)}
                    </button>
                  ))}
                </div>
              )}
              {mobileGroup === 'color' && (
                <div className="sheet-color-list">
                  {colors.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className={mobilePreviewFilters.colors.includes(item.key) ? 'selected' : ''}
                      aria-pressed={mobilePreviewFilters.colors.includes(item.key)}
                      onClick={() => {
                        const next = new Set(mobilePreviewFilters.colors);
                        next.has(item.key) ? next.delete(item.key) : next.add(item.key);
                        setMobileDraft((draft) => ({ ...draft, colors: [...next] }));
                      }}
                    >
                      <ColorDot color={item} />
                      {pick(item.name)}
                      {mobilePreviewFilters.colors.includes(item.key) && (
                        <Icon name="check" size={19} />
                      )}
                    </button>
                  ))}
                </div>
              )}
              {mobileGroup === 'price' && (
                <div className="sheet-radio-list">
                  {[
                    ['', '', pick({ en: 'All prices', ar: 'كل الأسعار' })],
                    ...[
                      [0, 25],
                      [25, 50],
                      [50, 100],
                      [100, null],
                    ].map(([from, to]) => {
                      const min = String(preset(from));
                      const max = to === null ? '' : String(preset(to));
                      return [
                        min,
                        max,
                        max ? `${formatBound(min)} – ${formatBound(max)}` : `${formatBound(min)}+`,
                      ];
                    }),
                  ].map(([min, max, label]) => (
                    <button
                      key={`${min}-${max}`}
                      type="button"
                      className={
                        mobilePreviewFilters.priceMin === min &&
                        mobilePreviewFilters.priceMax === max
                          ? 'selected'
                          : ''
                      }
                      aria-pressed={
                        mobilePreviewFilters.priceMin === min &&
                        mobilePreviewFilters.priceMax === max
                      }
                      onClick={() =>
                        setMobileDraft((draft) => ({ ...draft, priceMin: min, priceMax: max }))
                      }
                    >
                      <bdi>{label}</bdi>
                      {mobilePreviewFilters.priceMin === min &&
                        mobilePreviewFilters.priceMax === max && <Icon name="check" size={19} />}
                    </button>
                  ))}
                </div>
              )}
              {mobileGroup === 'availability' && (
                <div className="sheet-toggle-list">
                  {[
                    ['inStock', t.shop.inStock],
                    ['newOnly', t.shop.newOnly],
                    ['bestOnly', t.shop.bestOnly],
                  ].map(([key, label]) => (
                    <label key={key}>
                      <span>{label}</span>
                      <input
                        type="checkbox"
                        checked={mobilePreviewFilters[key]}
                        onChange={(event) =>
                          setMobileDraft((draft) => ({ ...draft, [key]: event.target.checked }))
                        }
                      />
                    </label>
                  ))}
                </div>
              )}
              <div className="filter-sheet-actions">
                <button
                  type="button"
                  className="filters-clear"
                  onClick={() =>
                    setMobileDraft({
                      reset: true,
                      collection: '',
                      q: '',
                      sizes: [],
                      colors: [],
                      priceMin: '',
                      priceMax: '',
                      inStock: false,
                      newOnly: false,
                      bestOnly: false,
                    })
                  }
                >
                  {t.common.clearAll}
                </button>
                <button
                  type="button"
                  className="btn-primary block"
                  onClick={() => {
                    if (Object.keys(mobileDraft || {}).length) onChange(mobileDraft);
                    else closeSheets();
                  }}
                >
                  {resultCount(mobilePreviewCount, lang)}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
      {sortOpen &&
        createPortal(
          <div
            className={`filters-drawer sort-sheet${sortOpen ? ' open' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-label={t.shop.sortBy}
            hidden={!sortOpen}
          >
            <div className="filters-drawer-backdrop" onClick={() => closeSheets()} />
            <div ref={sortPanelRef} className="filters-drawer-panel mobile-filter-sheet">
              <div className="filters-drawer-head">
                <h2>{t.shop.sortBy}</h2>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => {
                    closeSheets();
                  }}
                  aria-label={t.common.close}
                >
                  <Icon name="close" />
                </button>
              </div>
              <div
                className="sheet-radio-list"
                role="radiogroup"
                tabIndex={-1}
                aria-label={t.shop.sortBy}
                onKeyDown={(event) => {
                  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
                  event.preventDefault();
                  const options = [...event.currentTarget.querySelectorAll('button')];
                  const current = options.indexOf(event.target);
                  const index =
                    event.key === 'Home'
                      ? 0
                      : event.key === 'End'
                        ? options.length - 1
                        : (current + (event.key === 'ArrowUp' ? -1 : 1) + options.length) %
                          options.length;
                  options[index]?.focus();
                }}
              >
                {SORT_OPTIONS.map((value) => {
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={sort === value}
                      className={sort === value ? 'selected' : ''}
                      onClick={() => {
                        updateParams((p) =>
                          value === 'featured' ? p.delete('sort') : p.set('sort', value),
                        );
                      }}
                    >
                      {labels[value]}
                      {sort === value && <Icon name="check" size={19} />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
