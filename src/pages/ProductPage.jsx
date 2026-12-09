import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, Link, useSearchParams } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { useCart, cartKey } from '../context/CartContext';
import { useRecentlyViewed } from '../hooks/useRecentlyViewed';
import { SITE } from '../config';
import { trackEvent } from '../utils/analytics';
import Seo from '../components/common/Seo';
import Breadcrumbs from '../components/common/Breadcrumbs';
import SmartImage from '../components/common/SmartImage';
import Price from '../components/common/Price';
import Badge from '../components/common/Badge';
import Accordion from '../components/common/Accordion';
import Modal from '../components/common/Modal';
import ShareButtons from '../components/common/ShareButtons';
import ProductCard from '../components/shop/ProductCard';
import { ColorSelector, SizeSelector } from '../components/shop/VariantSelector';
import { getProduct, getProductById, relatedProducts, isLowStock } from '../data/products';
import { getCategory, getSubcategory } from '../data/categories';
import { getSizeGuide } from '../data/sizeGuide';
import NotFoundPage from './NotFoundPage';
import { useCompare } from '../context/CompareContext';
import Recommendations from '../components/recommendations/Recommendations';
import { useWishlist } from '../hooks/useWishlist';
import Icon from '../components/icons/Icon';
import PurchaseActions from '../components/shop/PurchaseActions';
import '../styles/product-size-jump.css';

const MediaLightbox = lazy(() => import('../components/media/MediaLightbox'));

export default function ProductPage() {
  const { slug } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { t, pick, lang } = useLanguage();
  const { addItem } = useCart();
  const compare = useCompare();
  const wishlist = useWishlist();
  const { ids, record } = useRecentlyViewed();

  const product = getProduct(slug);

  const [color, setColor] = useState('');
  const [size, setSize] = useState('');
  const [qty, setQty] = useState(1);
  const [activeImg, setActiveImg] = useState(0);
  const [guideOpen, setGuideOpen] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [stockSnapshot, setStockSnapshot] = useState(null);
  const productSizes = useRef(null);

  useEffect(() => {
    if (
      !product ||
      product.available === false ||
      product.comingSoon ||
      (product.fulfillmentType && product.fulfillmentType !== 'physical')
    ) return undefined;

    let active = true;
    let refreshInterval = null;
    const refresh = async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const response = await fetch('/api/center-vision-inventory', { cache: 'no-store' });
        if (!response.ok) return;
        const data = await response.json();
        if (!active) return;
        if (data.authority !== 'center-vision') {
          setStockSnapshot(null);
          return;
        }
        const inventory = Object.create(null);
        for (const variant of Array.isArray(data.variants) ? data.variants : []) {
          if (typeof variant?.sku === 'string' && Number.isFinite(variant.available)) {
            inventory[variant.sku] = Math.max(0, Math.trunc(variant.available));
          }
        }
        setStockSnapshot({ slug, inventory });
        // Poll only when the central warehouse is the active source of truth.
        if (refreshInterval === null) refreshInterval = setInterval(refresh, 120_000);
      } catch {
        // Keep the last trusted snapshot if the warehouse endpoint briefly fails.
      }
    };
    void refresh();
    return () => {
      active = false;
      if (refreshInterval !== null) clearInterval(refreshInterval);
    };
  }, [slug]);

  const authoritativeStock = stockSnapshot?.slug === slug ? stockSnapshot.inventory : null;
  const effectiveStock = (variant) =>
    authoritativeStock === null ? variant.stock : (authoritativeStock[variant.sku] ?? 0);

  useEffect(() => {
    if (product) {
      record(product.id);
      trackEvent('view_item', { item_id: product.id, item_name: pick(product.name) });
      const requestedColor = searchParams.get('color');
      const initialColor = product.colors.some((c) => c.key === requestedColor)
        ? requestedColor
        : product.colors[0]?.key || '';
      setColor(initialColor);
      setSize(product.sizes.length === 1 ? product.sizes[0] : '');
      setQty(1);
      setActiveImg(0);
      setError('');
    }
  }, [slug]);

  const gallery = useMemo(() => {
    if (!product) return [];
    const selected = product.colors.find((c) => c.key === color);
    const variantImages = product.colors.map((c) => c.image).filter(Boolean);
    return [selected?.image || product.image, ...variantImages, product.hoverImage, ...(product.gallery || [])]
      .filter(Boolean)
      .filter((src, index, arr) => arr.indexOf(src) === index);
  }, [product, color]);

  const needsColor = product && product.colors.length > 1;
  const needsSize = product && !(product.sizes.length === 1 && product.sizes[0] === 'OS');

  const matchedVariant = useMemo(() => {
    if (!product) return null;
    return (
      product.variants.find(
        (v) => (!needsColor || v.color === color) && (!needsSize || v.size === size),
      ) || null
    );
  }, [product, color, size, needsColor, needsSize]);

  const stockForSize = (s) => {
    if (!product) return 0;
    const vs = product.variants.filter((v) => v.size === s && (!needsColor || v.color === color));
    return vs.reduce((sum, v) => sum + effectiveStock(v), 0);
  };

  if (!product) return <NotFoundPage />;

  const comingSoon = product.available === false || product.comingSoon === true;
  const soldOut = product.availability === 'sold-out';
  const low = matchedVariant ? effectiveStock(matchedVariant) <= (product.lowStockThreshold || 3) : isLowStock(product);
  const onSale = product.compareAt && product.compareAt > product.price;
  const maxStock = matchedVariant ? Math.min(effectiveStock(matchedVariant), 99) : 0;
  const purchaseQty = Math.min(qty, maxStock || 1);
  const hasSizeChoices = needsSize && product.sizes.some((option) => stockForSize(option) > 0);
  const sizeJumpLabel = size && stockForSize(size) > 0
    ? pick({ en: 'Change size', ar: 'غيّر المقاس' })
    : pick({ en: 'Choose size', ar: 'اختار المقاس' });
  const jumpToSizes = () => {
    const group = productSizes.current;
    const target =
      group?.querySelector('button[role="radio"][aria-checked="true"]:enabled') ||
      group?.querySelector('button[role="radio"]:enabled');
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'center', inline: 'nearest' });
  };

  const cat = getCategory(product.category);
  const sub = getSubcategory(product.category, product.subcategory);
  const crumbs = [
    { label: t.nav.shop, to: '/shop' },
    ...(cat ? [{ label: pick(cat.name), to: `/shop/${product.category}` }] : []),
    ...(sub
      ? [{ label: pick(sub.name), to: `/shop/${product.category}/${product.subcategory}` }]
      : []),
    { label: pick(product.name) },
  ];

  const addToCart = () => {
    if (soldOut || comingSoon || adding) return;
    if (needsColor && !color) {
      setError(t.product.chooseColor);
      return;
    }
    if (needsSize && !size) {
      setError(t.product.chooseSize);
      return;
    }
    if (!matchedVariant || effectiveStock(matchedVariant) <= 0) {
      setError(t.common.outOfStock);
      return;
    }
    setError('');
    setAdding(true);
    const variantKey = `${matchedVariant.color}-${matchedVariant.size}`;
    addItem({
      key: cartKey('product', product.id, variantKey),
      type: 'product',
      id: product.id,
      slug: product.slug,
      name: product.name,
      image: gallery[0],
      price: product.price,
      size: matchedVariant.size,
      color: matchedVariant.color,
      sku: matchedVariant.sku,
      maxStock: effectiveStock(matchedVariant),
      href: `/products/${product.slug}`,
      quantity: purchaseQty,
    });
    trackEvent('add_to_cart', {
      item_id: product.id,
      item_name: pick(product.name),
      quantity: purchaseQty,
      value: product.price * purchaseQty,
    });
    window.setTimeout(() => setAdding(false), 250);
  };

  const guide = product.sizeGuide ? getSizeGuide(product.sizeGuide) : null;
  const related = relatedProducts(product);
  const recent = ids
    .filter((id) => id !== product.id)
    .map(getProductById)
    .filter(Boolean)
    .slice(0, 4);

  const details = [
    product.material && { title: t.product.material, content: <p>{pick(product.material)}</p> },
    product.fit && { title: t.product.fit, content: <p>{pick(product.fit)}</p> },
    product.care && { title: t.product.care, content: <p>{pick(product.care)}</p> },
    (pick(product.features) || []).length > 0 && {
      title: t.product.features,
      content: (
        <ul className="tick-list">
          {pick(product.features).map((f, i) => (
            <li key={i}>{f}</li>
          ))}
        </ul>
      ),
    },
    { title: t.product.shipping, content: <p>{t.product.shippingText}</p> },
  ].filter(Boolean);

  const availabilitySchema = comingSoon
    ? 'https://schema.org/PreOrder'
    : soldOut
    ? 'https://schema.org/OutOfStock'
    : 'https://schema.org/InStock';
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: pick(product.name),
      description: pick(product.description),
      sku: product.sku,
      image: `${SITE.domain}${gallery[0]}`,
      brand: { '@type': 'Brand', name: SITE.name },
      offers: {
        '@type': 'Offer',
        priceCurrency: product.currency || SITE.currency,
        ...(comingSoon ? {} : { price: product.price }),
        availability: availabilitySchema,
        url: `${SITE.domain}/products/${product.slug}`,
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [{ name: t.nav.home, url: SITE.domain }, ...crumbs].map((c, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: c.label,
        ...(c.to ? { item: `${SITE.domain}${c.to}` } : {}),
      })),
    },
  ];

  return (
    <>
      <Seo
        title={pick(product.seoTitle) || pick(product.name)}
        description={pick(product.seoDescription) || pick(product.description)}
        path={`/products/${product.slug}`}
        image={product.socialImage || product.image}
        type="product"
        jsonLd={jsonLd}
      />
      <div className="container">
        <Breadcrumbs items={crumbs} />
      </div>

      <section className="section product-detail">
        <div className="container product-layout">
          <header className="product-heading">
            {sub && <p className="section-label">{pick(sub.name)}</p>}
            <h1 className="product-title">{pick(product.name)}</h1>
            <div className="product-price-row">
              {comingSoon ? (
                <span className="status-pill">{pick({ en: 'Coming Soon', ar: 'قريباً' })}</span>
              ) : (
                <Price amount={product.price} compareAt={product.compareAt} size="lg" />
              )}
              {!comingSoon && !soldOut && hasSizeChoices && (
                <button
                  type="button"
                  className="product-size-jump"
                  aria-controls="gear-product-sizes"
                  onClick={jumpToSizes}
                >
                  {sizeJumpLabel}
                  <Icon name="arrow" size={16} />
                </button>
              )}
            </div>
          </header>
          {/* Gallery */}
          <div className="product-gallery">
            <div className="gallery-main">
              <button
                type="button"
                className="gallery-open"
                onClick={() => setLightboxOpen(true)}
                aria-label={pick({ en: 'View full screen', ar: 'عرض بملء الشاشة' })}
              >
                <SmartImage
                  src={gallery[activeImg]}
                  alt={pick(product.alt)}
                  eager={activeImg === 0}
                  className="gallery-image"
                />
                <span>{pick({ en: 'View full screen', ar: 'عرض كامل' })}</span>
              </button>
              <div className="product-card-badges">
                {comingSoon && <Badge tone="limited">{pick({ en: 'Coming Soon', ar: 'قريباً' })}</Badge>}
                {!comingSoon && soldOut && <Badge tone="sold">{t.badge.soldOut}</Badge>}
                {!comingSoon && !soldOut && onSale && <Badge tone="sale">{t.badge.sale}</Badge>}
                {!comingSoon && !soldOut && product.newArrival && <Badge tone="new">{t.badge.new}</Badge>}
                {!comingSoon && !soldOut && low && <Badge tone="limited">{t.badge.limited}</Badge>}
              </div>
            </div>
            {gallery.length > 1 && (
              <div className="gallery-thumbs">
                {gallery.map((src, i) => (
                  <button
                    key={i}
                    type="button"
                    className={`gallery-thumb${activeImg === i ? ' active' : ''}`}
                    onClick={() => setActiveImg(i)}
                    aria-label={`${pick(product.name)} ${i + 1}`}
                    aria-pressed={activeImg === i}
                  >
                    <SmartImage src={src} alt="" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Info */}
          <div className="product-info">
            <p className="product-desc">{pick(product.description)}</p>
            <span className="product-sku">
              {t.product.sku}: {product.sku}
            </span>

            {!comingSoon && !soldOut && (
              <>
                <ColorSelector
                  colors={product.colors}
                  value={color}
                  onChange={(c) => {
                    setColor(c);
                    if (needsSize && !product.variants.some((variant) => variant.color === c && variant.size === size && effectiveStock(variant) > 0)) setSize('');
                    setQty(1);
                    setActiveImg(0);
                    setError('');
                    setSearchParams((params) => {
                      params.set('color', c);
                      return params;
                    }, { replace: true });
                  }}
                />
                {needsSize && (
                  <div className="size-block" id="gear-product-sizes" ref={productSizes}>
                    <div className="size-head">
                      <span className="variant-label">{t.common.size}</span>
                      {guide && (
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => setGuideOpen(true)}
                        >
                          <Icon name="ruler" size={21} />
                          {t.product.sizeGuide}
                        </button>
                      )}
                    </div>
                    <SizeSelector
                      sizes={product.sizes}
                      value={size}
                      onChange={(s) => {
                        setSize(s);
                        setQty(1);
                        setError('');
                      }}
                      stockFor={stockForSize}
                    />
                  </div>
                )}

                {matchedVariant && low && effectiveStock(matchedVariant) > 0 && (
                  <p className="stock-note">{t.product.lowStock}</p>
                )}

                <p className="product-purchase-status" role="status">
                  {needsSize && !size
                    ? pick({ en: 'Choose a size to add this item.', ar: 'اختار المقاس باش تضيف القطعة.' })
                    : maxStock <= 0
                      ? t.common.outOfStock
                      : pick({ en: 'Review delivery and payment options at checkout.', ar: 'راجع خيارات التوصيل والدفع عند إتمام الطلب.' })}
                </p>
                <PurchaseActions
                  quantity={purchaseQty}
                  showQuantity={maxStock > 0}
                  onQuantityChange={setQty}
                  max={maxStock || 1}
                  onAdd={addToCart}
                  addDisabled={!matchedVariant || effectiveStock(matchedVariant) <= 0}
                  adding={adding}
                  favorite={wishlist.has(product.id)}
                  onFavorite={() => wishlist.toggle(product.id)}
                />
                {error && (
                  <p className="form-error" role="alert">
                    {error}
                  </p>
                )}
              </>
            )}

            {comingSoon && (
              <div className="soldout-block">
                <p className="stock-note">{pick({ en: 'This Own The Game piece is coming soon.', ar: 'هذه القطعة من مجموعة Own The Game ستتوفر قريباً.' })}</p>
                <PurchaseActions quantity={1} showQuantity={false} onAdd={() => {}} addDisabled favorite={wishlist.has(product.id)} onFavorite={() => wishlist.toggle(product.id)} />
              </div>
            )}

            {!comingSoon && soldOut && (
              <div className="soldout-block">
                <p className="stock-note">{t.product.soldOut}</p>
                <PurchaseActions
                  quantity={1}
                  showQuantity={false}
                  onAdd={() => {}}
                  addDisabled
                  favorite={wishlist.has(product.id)}
                  onFavorite={() => wishlist.toggle(product.id)}
                />
                <Link to="/shop" className="btn-secondary block continue-shopping-link">
                  {t.common.continueShopping}
                </Link>
              </div>
            )}

            <button
              type="button"
              className={`btn-secondary compare-product${compare.has(product.id) ? ' active' : ''}`}
              onClick={() => compare.toggle(product.id)}
            >
              {pick({
                en: compare.has(product.id) ? 'Remove from compare' : 'Compare product',
                ar: compare.has(product.id) ? 'إزالة من المقارنة' : 'قارن المنتج',
              })}
            </button>

            <ShareButtons
              title={pick(product.name)}
              text={pick(product.description)}
              label={t.product.share}
            />

            <div className="product-accordion">
              <Accordion items={details} />
            </div>
          </div>
        </div>
      </section>

      {lightboxOpen && (
        <Suspense fallback={null}>
          <MediaLightbox
            open
            onClose={() => setLightboxOpen(false)}
            items={gallery}
            index={activeImg}
            onIndexChange={setActiveImg}
            label={pick(product.name)}
          />
        </Suspense>
      )}

      {guide && (
        <Modal open={guideOpen} onClose={() => setGuideOpen(false)} title={pick(guide.title)}>
          <SizeGuideTable guide={guide} lang={lang} />
        </Modal>
      )}

      {related.length > 0 && (
        <section className="section section--muted">
          <div className="container">
            <h2 className="section-title">{t.product.related}</h2>
            <div className="product-grid">
              {related.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          </div>
        </section>
      )}

      <Recommendations current={product} />

      {recent.length > 0 && (
        <section className="section">
          <div className="container">
            <h2 className="section-title">{t.product.recentlyViewed}</h2>
            <div className="product-grid">
              {recent.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          </div>
        </section>
      )}
    </>
  );
}

function SizeGuideTable({ guide, lang }) {
  return (
    <div className="size-table-wrap">
      <table className="size-table">
        <thead>
          <tr>
            {guide.columns.map((c, i) => (
              <th key={i}>{c[lang] ?? c.en}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {guide.rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
