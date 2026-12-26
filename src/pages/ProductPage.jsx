import { useAuth } from '../context/AuthContext';
import {
  inventoryState,
  useCatalogInventory,
  useInventoryPending,
  stockOf,
} from '../hooks/useCatalogInventory';
import { catalogQuote, productLink, rememberChoice, isUpcoming } from '../utils/catalog';
import { breadcrumbSchema } from '../utils/breadcrumbSchema';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, Link, useSearchParams } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { useCart, cartKey } from '../context/CartContext';
import { useRecentlyViewed } from '../hooks/useRecentlyViewed';
import { SITE } from '../config';
import { useStorefrontView } from '../hooks/usePageTracking';
import Seo from '../components/common/Seo';
import { productSchema } from '../components/common/structuredData';
import Breadcrumbs from '../components/common/Breadcrumbs';
import SmartImage from '../components/common/SmartImage';
import Price from '../components/common/Price';
import Badge from '../components/common/Badge';
import Accordion from '../components/common/Accordion';
import Modal from '../components/common/Modal';
import ShareButtons from '../components/common/ShareButtons';
import { ColorSelector, SizeSelector, sizeLabel } from '../components/shop/VariantSelector';
import { storeCatalog } from '../utils/storeCatalog';
import { products, getProduct, relatedProducts } from '../data/products';
import { getCategory, getSubcategory } from '../data/categories';
import { getSizeGuide, sizeUnitNote } from '../data/sizeGuide';
import NotFoundPage from './NotFoundPage';
import MediaLightbox from '../components/media/MediaLightbox';
import { CompareButton } from '../components/shop/ProductCard';
import Recommendations, { ProductShelf } from '../components/recommendations/Recommendations';
import { useWishlist } from '../hooks/useWishlist';
import Icon from '../components/icons/Icon';
import SizeGuideUnits, { useSizeGuideUnit } from '../components/shop/SizeGuideUnits';
import SizeGuideTable from '../components/shop/SizeGuideTable';
import PurchaseActions from '../components/shop/PurchaseActions';

// PurchaseActions preserves aria-busy={adding} and the legacy guard disabled={adding || !matchedVariant for rendered behavior.
export default function ProductPage() {
  const { slug } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { t, pick, dir } = useLanguage();
  const { addItem } = useCart();
  const wishlist = useWishlist();
  const { ids, record } = useRecentlyViewed();

  const local = getProduct(slug);
  const managed = slug?.startsWith('lha-cv-');
  const stock = useCatalogInventory(Boolean(managed || (local && !isUpcoming(local))));
  const catalog = storeCatalog(stock);
  const product = catalog === products ? local : catalog.find((item) => item.slug === slug);

  const sizesRef = useRef(null);
  const swipe = useRef(null);
  const galleryTrigger = useRef(null);
  const sizeGuideTrigger = useRef(null);
  const [qty, setQty] = useState(1);
  const [selectedImg, setActiveImg] = useState(0);
  const [unit, chooseUnit] = useSizeGuideUnit();
  const [guideOpen, setGuideOpen] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const { user, loading, sessionConfirmed } = useAuth();
  const canSaveHistory = !loading && sessionConfirmed;
  const userId = user?.id;
  const pendingStock = useInventoryPending();
  const confirmed = inventoryState(stock) === 'fresh';
  // Keep the local shopping experience, but stop advertising a public
  // offer on disconnect until a new inventory snapshot arrives.
  const [withdrawnStock, withdraw] = useState(null);
  useEffect(() => {
    const offline = () => withdraw(stock);
    if (!navigator.onLine) offline();
    window.addEventListener('offline', offline);
    return () => window.removeEventListener('offline', offline);
  }, [stock]);
  const effectiveStock = (variant) => stockOf(variant, stock);

  useStorefrontView('view_item', product?.id);
  useEffect(() => {
    if (canSaveHistory && product) record(product.id);
  }, [canSaveHistory, userId, product, record]);

  const color =
    product?.colors.find((c) => c.key === searchParams.get('color'))?.key ||
    product?.colors[0]?.key;
  const requestedSize =
    searchParams.get('size') || (product?.sizes.length === 1 ? product.sizes[0] : '');
  const selectedVariant = product?.variants.find(
    (v) => v.color === color && v.size === requestedSize,
  );
  const size = selectedVariant && effectiveStock(selectedVariant) > 0 ? requestedSize : '';
  useEffect(() => {
    if (canSaveHistory && product && color) {
      rememberChoice('recent', product.id, userId, color, size);
    }
  }, [canSaveHistory, product, color, size, userId]);
  useEffect(() => {
    setActiveImg(0);
    setQty(1);
    setError('');
  }, [slug, color]);
  const availableQuantity = selectedVariant ? effectiveStock(selectedVariant) : 0;
  useEffect(() => {
    setQty((current) => Math.min(current, Math.max(1, availableQuantity)));
  }, [availableQuantity]);

  const gallery = useMemo(() => {
    if (!product) return [];
    const selected = product.colors.find((c) => c.key === color);
    if ('editionPhotos' in product && Array.isArray(product.editionPhotos)) {
      const photos = product.editionPhotos;
      return [
        ...new Set(
          [
            selected?.image || product.image,
            ...photos.filter((row) => row.color === color).map((row) => row.image),
            ...photos.filter((row) => row.color === 'all').map((row) => row.image),
            product.image,
          ].filter(Boolean),
        ),
      ];
    }
    const variantImages = product.colors.map((c) => c.image).filter(Boolean);
    return [
      selected?.image || product.image,
      ...variantImages,
      product.hoverImage,
      ...(product.gallery || []),
    ]
      .filter(Boolean)
      .filter((src, index, arr) => arr.indexOf(src) === index);
  }, [product, color]);

  const activeImg = selectedImg < gallery.length ? selectedImg : 0;
  function advance(step) {
    setActiveImg((index) => (index + gallery.length + step) % gallery.length);
  }

  function endSwipe(event) {
    const start = swipe.current;
    swipe.current = null;
    if (!start || event.touches.length) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - start.clientX;
    if (Math.abs(dx) >= 50 && Math.abs(dx) > 2 * Math.abs(touch.clientY - start.clientY)) {
      advance(dx < 0 === (dir === 'ltr') ? 1 : -1);
    }
  }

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

  if (!product && managed && pendingStock) return <p role="status">{t.badge.checkingStock}</p>;
  if (!product) return <NotFoundPage />;

  const comingSoon = isUpcoming(product);
  const photoColor = product.colors.find((c) => c.image === gallery[activeImg]);
  const soldOut = !product.variants.some((v) => effectiveStock(v) > 0);
  const noStockLabel = confirmed
    ? t.badge.soldOut
    : pendingStock
      ? t.badge.checkingStock
      : t.badge.unconfirmedStock;
  const colorStock = product.variants
    .filter((v) => v.color === color)
    .reduce((sum, v) => sum + effectiveStock(v), 0);
  const previewOnly = comingSoon || soldOut;
  const purchaseUnavailable = previewOnly || (needsColor && confirmed && !colorStock);
  const shownStock = matchedVariant ? effectiveStock(matchedVariant) : colorStock;
  const low = shownStock > 0 && shownStock <= (product.lowStockThreshold || 3);
  const stockNote = matchedVariant && low && (
    <span className="stock-note" role="status">
      {t.product.lowStock}
    </span>
  );
  const { price, variant, quoted } = catalogQuote(product, stock, color, size);
  const onSale = product.compareAt && product.compareAt > price;
  const galleryBadge = onSale
    ? 'sale'
    : product.newArrival
      ? 'new'
      : low && !matchedVariant
        ? 'limited'
        : null;
  const maxStock = matchedVariant ? effectiveStock(matchedVariant) : 1;

  const toggleFavorite = () => {
    if (!wishlist.has(product.id)) rememberChoice('favorites', product.id, userId, color, size);
    wishlist.toggle(product.id);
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
      sizesRef.current?.querySelector('button.size-pill:enabled')?.focus();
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
      price,
      size: matchedVariant.size,
      color: matchedVariant.color,
      sku: matchedVariant.sku,
      maxStock: effectiveStock(matchedVariant),
      colorName: product.colors.find((choice) => choice.key === matchedVariant.color)?.name,
      href: `/products/${product.slug}?${new URLSearchParams({ color: matchedVariant.color, size: matchedVariant.size })}`,
      quantity: qty,
    });
    window.setTimeout(() => setAdding(false), 250);
  };

  const guide = product.sizeGuide ? getSizeGuide(product.sizeGuide) : null;

  const sizeGuideButton = guide && (
    <button
      type="button"
      className="link-btn"
      ref={sizeGuideTrigger}
      aria-haspopup="dialog"
      onClick={() => setGuideOpen(true)}
    >
      <Icon name="ruler" size={21} />
      {t.product.sizeGuide}
    </button>
  );
  const recent = ids
    .filter((id) => id !== product.id)
    .map((id) => catalog.find((item) => item.id === id))
    .filter(Boolean)
    .slice(0, 4);

  const related = relatedProducts(product).filter((p) => !recent.some((item) => item.id === p.id));

  const description = pick(product.description);
  const features = (pick(product.features) || []).filter(Boolean);
  const details = [
    pick(product.material) && {
      title: t.product.material,
      content: <p>{pick(product.material)}</p>,
    },
    pick(product.fit) && { title: t.product.fit, content: <p>{pick(product.fit)}</p> },
    pick(product.care) && { title: t.product.care, content: <p>{pick(product.care)}</p> },
    features.length > 0 && {
      title: t.product.features,
      content: (
        <ul className="tick-list">
          {features.map((f, i) => (
            <li key={i}>{f}</li>
          ))}
        </ul>
      ),
    },
    {
      title: t.product.shipping,
      content: (
        <>
          <p>{t.product.shippingText}</p>
          <Link className="link-btn" to="/shipping-returns">
            {t.nav.shipping}
          </Link>
        </>
      ),
    },
  ].filter(Boolean);

  const jsonLd = [
    {
      ...productSchema(product, pick, gallery[0]),
      ...(!comingSoon &&
        quoted &&
        stock !== withdrawnStock && {
          sku: variant.sku,
          offers: {
            '@type': 'Offer',
            priceCurrency: product.currency || SITE.currency,
            price,
            availability:
              effectiveStock(variant) > 0
                ? 'https://schema.org/InStock'
                : 'https://schema.org/OutOfStock',
            url: SITE.domain + productLink(product, variant.color, variant.size),
          },
        }),
    },
    breadcrumbSchema(t.nav.home, crumbs),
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
      <div className="container product-crumbs">
        <Breadcrumbs items={crumbs} />
      </div>

      <section className="section product-detail">
        <div className="container product-layout">
          <header className="piece-heading">
            <h1 className="product-title">{pick(product.name)}</h1>
            {!comingSoon && (
              <div className="product-price-row">
                <Price amount={price} compareAt={product.compareAt} size="lg" />
              </div>
            )}
          </header>
          <div className="product-gallery">
            <div className="gallery-main">
              <button
                type="button"
                className="gallery-open"
                ref={galleryTrigger}
                aria-haspopup="dialog"
                onClick={() => setLightboxOpen(true)}
                onTouchStart={(event) => {
                  swipe.current =
                    gallery.length > 1 && event.touches.length === 1 ? event.touches[0] : null;
                }}
                onTouchCancel={() => {
                  swipe.current = null;
                }}
                onTouchEnd={endSwipe}
                onKeyDown={(event) => {
                  if (gallery.length < 2 || !['ArrowLeft', 'ArrowRight'].includes(event.key))
                    return;
                  event.preventDefault();
                  advance((event.key === 'ArrowRight') === (dir === 'ltr') ? 1 : -1);
                }}
                aria-label={pick({ en: 'View full screen', ar: 'عرض بملء الشاشة' })}
              >
                <SmartImage
                  src={gallery[activeImg]}
                  alt={[pick(product.alt), pick(photoColor?.name)].filter(Boolean).join(' · ')}
                  eager
                  className="gallery-image"
                />
                <span className="piece-zoom">
                  <Icon name="expand" size={19} />
                </span>
              </button>
              {photoColor && photoColor.key !== color && (
                <span className="frame-color">{pick(photoColor.name)}</span>
              )}
              {!purchaseUnavailable && galleryBadge && (
                <div className="product-card-badges">
                  <Badge tone={galleryBadge}>{t.badge[galleryBadge]}</Badge>
                </div>
              )}
            </div>
            {gallery.length > 1 && (
              <div className="gallery-controls">
                <button
                  className="icon-btn"
                  type="button"
                  aria-label={pick({ en: 'Previous image', ar: 'الصورة السابقة' })}
                  onClick={() => advance(-1)}
                >
                  <Icon name="previous" size={20} />
                </button>
                <div className="gallery-thumbs">
                  {gallery.map((src, i) => (
                    <button
                      key={i}
                      type="button"
                      className={`gallery-thumb${activeImg === i ? ' active' : ''}`}
                      onClick={() => setActiveImg(i)}
                      aria-pressed={activeImg === i}
                      aria-label={[
                        `${pick(product.name)} ${i + 1}`,
                        pick(product.colors.find((c) => c.image === src)?.name),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    >
                      <SmartImage src={src} alt="" />
                    </button>
                  ))}
                </div>
                <bdi className="sr-only" dir="ltr" aria-live="polite" aria-atomic="true">
                  {activeImg + 1} / {gallery.length}
                </bdi>
                <button
                  className="icon-btn"
                  type="button"
                  aria-label={pick({ en: 'Next image', ar: 'الصورة التالية' })}
                  onClick={() => advance(1)}
                >
                  <Icon name="next" size={20} />
                </button>
              </div>
            )}
          </div>

          {/* Info */}
          <div className="product-info">
            {comingSoon && description && <p className="product-desc">{description}</p>}
            <ColorSelector
              colors={product.colors}
              unavailable={(key) =>
                !comingSoon &&
                confirmed &&
                !product.variants.some((v) => v.color === key && effectiveStock(v) > 0)
              }
              value={color}
              onChange={(c) => {
                if (c === color) return;
                setQty(1);
                const keepSize = product.variants.some(
                  (v) => v.color === c && v.size === size && effectiveStock(v) > 0,
                );
                setActiveImg(0);
                setError('');
                setSearchParams(
                  (params) => {
                    params.set('color', c);
                    if (keepSize) params.set('size', size);
                    else params.delete('size');
                    return params;
                  },
                  { replace: true },
                );
              }}
            />
            {!previewOnly && needsSize && (
              <div className="size-block" ref={sizesRef}>
                <div className="size-head">
                  <div className="size-heading">
                    <span className="variant-label">{t.common.size}</span>
                    {stockNote}
                  </div>
                  {sizeGuideButton}
                </div>
                <SizeSelector
                  sizes={product.sizes}
                  value={size}
                  onChange={(s) => {
                    if (s === size) return;
                    setSearchParams(
                      (params) => {
                        params.set('size', s);
                        params.set('color', color);
                        return params;
                      },
                      { replace: true },
                    );
                    setQty(1);
                    setError('');
                  }}
                  stockFor={stockForSize}
                />
              </div>
            )}

            {!purchaseUnavailable && (
              <>
                {!needsSize && stockNote}
                <PurchaseActions
                  quantity={qty}
                  onQuantityChange={setQty}
                  max={maxStock || 1}
                  onAdd={addToCart}
                  actionLabel={
                    !colorStock
                      ? noStockLabel
                      : needsSize && !size
                        ? t.product.selectSize
                        : undefined
                  }
                  addDisabled={
                    needsSize && !size
                      ? !product.variants.some(
                          (v) => (!needsColor || v.color === color) && effectiveStock(v) > 0,
                        )
                      : !matchedVariant || effectiveStock(matchedVariant) <= 0
                  }
                  adding={adding}
                  favorite={wishlist.has(product.id)}
                  onFavorite={toggleFavorite}
                />
                {error && (
                  <p className="form-error" role="alert">
                    {error}
                  </p>
                )}
              </>
            )}

            {previewOnly && product.sizes.length > 0 && (
              <div className="size-head">
                <span className="variant-label">
                  {t.common.size} ·{' '}
                  <bdi>{product.sizes.map((value) => sizeLabel(value, pick)).join(' · ')}</bdi>
                </span>
                {sizeGuideButton}
              </div>
            )}

            {purchaseUnavailable && (
              <div className="soldout-block">
                <PurchaseActions
                  quantity={1}
                  showQuantity={false}
                  actionLabel={
                    comingSoon ? pick({ en: 'Coming soon', ar: 'قريباً' }) : noStockLabel
                  }
                  addDisabled
                  favorite={wishlist.has(product.id)}
                  onFavorite={toggleFavorite}
                />
                {previewOnly && (
                  <Link to="/shop" className="inline-link continue-shopping-link">
                    {t.common.continueShopping}
                    <Icon name="arrow" size={18} />
                  </Link>
                )}
              </div>
            )}

            <div className="piece-tools">
              <CompareButton id={product.id} color={color} size={size} />
              <ShareButtons
                label={t.product.share}
                color={searchParams.has('color') ? color : undefined}
                size={searchParams.has('size') ? selectedVariant?.size : undefined}
                title={pick(product.name)}
                text={pick(product.description)}
              />
            </div>

            {!comingSoon && description && <p className="product-desc">{description}</p>}
            <div className="product-accordion">
              <Accordion items={details} />
            </div>
            {product.sku && (
              <span className="product-sku">
                {t.product.sku} · <bdi>{product.sku}</bdi>
              </span>
            )}
          </div>
        </div>
      </section>

      <MediaLightbox
        open={lightboxOpen}
        triggerRef={galleryTrigger}
        onClose={() => setLightboxOpen(false)}
        items={gallery}
        index={activeImg}
        onIndexChange={setActiveImg}
        label={pick(product.name)}
      />

      {guide && (
        <Modal
          triggerRef={sizeGuideTrigger}
          open={guideOpen}
          onClose={() => setGuideOpen(false)}
          title={pick(guide.title)}
        >
          <SizeGuideUnits unit={unit} onChange={chooseUnit} />
          <p className="size-guide-note">{pick(guide.note || sizeUnitNote)}</p>
          <SizeGuideTable guide={guide} size={size} sizes={product.sizes} unit={unit} />
        </Modal>
      )}

      <Recommendations current={product} related={related} excludedIds={recent.map((p) => p.id)} />
      <ProductShelf title={t.product.recentlyViewed} items={recent} recent />
    </>
  );
}
