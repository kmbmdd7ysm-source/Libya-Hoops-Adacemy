import { useAuth } from '../context/AuthContext';
import {
  useCatalogInventory,
  useConfirmedCatalogInventory,
  stockOf,
} from '../hooks/useCatalogInventory';
import { confirmedQuantity, summarizeConfirmedInventory } from '../utils/confirmedInventory';
import { rememberChoice, isUpcoming } from '../utils/catalog';
import { useEffect, useMemo, useRef, useState } from 'react';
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
import { getProduct, getProductById, relatedProducts } from '../data/products';
import { getCategory, getSubcategory } from '../data/categories';
import { getSizeGuide, sizeUnitNote } from '../data/sizeGuide';
import NotFoundPage from './NotFoundPage';
import MediaLightbox from '../components/media/MediaLightbox';
import { useCompare } from '../context/CompareContext';
import Recommendations from '../components/recommendations/Recommendations';
import { useWishlist } from '../hooks/useWishlist';
import Icon from '../components/icons/Icon';
import SizeGuideTable from '../components/shop/SizeGuideTable';
import PurchaseActions from '../components/shop/PurchaseActions';

// PurchaseActions preserves aria-busy={adding} and the legacy guard disabled={adding || !matchedVariant for rendered behavior.
export default function ProductPage() {
  const { slug } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { t, pick } = useLanguage();
  const { addItem } = useCart();
  const compare = useCompare();
  const wishlist = useWishlist();
  const { ids, record } = useRecentlyViewed();

  const product = getProduct(slug);

  const sizesRef = useRef(null);
  const galleryTrigger = useRef(null);
  const sizeGuideTrigger = useRef(null);
  const [qty, setQty] = useState(1);
  const [activeImg, setActiveImg] = useState(0);
  const [guideOpen, setGuideOpen] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const userId = useAuth()?.user?.id;
  const inventoryEnabled = Boolean(product && !isUpcoming(product));
  const stock = useCatalogInventory(inventoryEnabled);
  const confirmedInventory = useConfirmedCatalogInventory(inventoryEnabled);
  const effectiveStock = (variant) => stockOf(variant, stock);

  useEffect(() => {
    if (product) {
      record(product.id);
      trackEvent('view_item', { item_id: product.id, item_name: pick(product.name) });
    }
  }, [slug]);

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
    if (product && color) rememberChoice('recent', product.id, userId, color, size);
  }, [product, color, size, userId]);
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

  const comingSoon = isUpcoming(product);
  const photoColor = product.colors.find((c) => c.image === gallery[activeImg]);
  const soldOut = !product.variants.some((v) => effectiveStock(v) > 0);
  const colorVariants = product.variants.filter((v) => v.color === color);
  const colorStock = colorVariants.reduce((sum, v) => sum + effectiveStock(v), 0);
  const confirmedProduct = summarizeConfirmedInventory(product.variants, confirmedInventory);
  const confirmedColor = summarizeConfirmedInventory(colorVariants, confirmedInventory);
  const verifiedQuantity = confirmedQuantity(selectedVariant, confirmedInventory);
  const shownStock = selectedVariant ? verifiedQuantity : confirmedColor.total;
  const low =
    shownStock != null && shownStock > 0 && shownStock <= (product.lowStockThreshold || 3);
  const shownAvailability = selectedVariant
    ? verifiedQuantity == null
      ? null
      : verifiedQuantity > 0
        ? 'InStock'
        : 'OutOfStock'
    : confirmedColor.availability;
  const notConfirmed = pick({ en: 'Stock not confirmed', ar: 'المخزون مش مؤكّد' });
  const chooseAnotherSize = pick({
    en: 'This size is out of stock. Choose another size.',
    ar: 'هالمقاس نفد. اختار مقاس ثاني.',
  });
  const onSale = product.compareAt && product.compareAt > product.price;
  const maxStock = matchedVariant ? effectiveStock(matchedVariant) : product.stock;

  const toggleFavorite = () => {
    if (!wishlist.has(product.id)) rememberChoice('favorites', product.id, userId, color, size);
    wishlist.toggle(product.id);
  };
  const compareFull = !compare.has(product.id) && compare.count >= compare.max;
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
      setError(verifiedQuantity === 0 ? t.common.outOfStock : notConfirmed);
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
      colorName: product.colors.find((choice) => choice.key === matchedVariant.color)?.name,
      href: `/products/${product.slug}?${new URLSearchParams({ color: matchedVariant.color, size: matchedVariant.size })}`,
      quantity: qty,
    });
    trackEvent('add_to_cart', {
      item_id: product.id,
      item_name: pick(product.name),
      quantity: qty,
      value: product.price * qty,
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
    .map(getProductById)
    .filter(Boolean)
    .slice(0, 4);

  const related = relatedProducts(product).filter((p) => !recent.some((item) => item.id === p.id));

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

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: pick(product.name),
      description: pick(product.description),
      sku: product.sku,
      image: `${SITE.domain}${gallery[0]}`,
      brand: { '@type': 'Brand', name: SITE.name },
      ...(!comingSoon && {
        offers: {
          '@type': 'Offer',
          priceCurrency: product.currency || SITE.currency,
          price: product.price,
          ...(confirmedProduct.availability &&
            (!selectedVariant || verifiedQuantity != null) && {
              availability: `https://schema.org/${confirmedProduct.availability}`,
            }),
          url: `${SITE.domain}/products/${product.slug}`,
        },
      }),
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
          <header className="piece-heading">
            {sub && <p className="section-label">{pick(sub.name)}</p>}
            <h1 className="product-title">{pick(product.name)}</h1>
            <div className="product-price-row">
              {comingSoon ? (
                <span className="status-pill">{pick({ en: 'Coming Soon', ar: 'قريباً' })}</span>
              ) : (
                <Price amount={product.price} compareAt={product.compareAt} size="lg" />
              )}
              <span className="product-sku">
                {t.product.sku}: {product.sku}
              </span>
            </div>
          </header>
          <div className="product-gallery">
            <div className="gallery-main">
              <button
                type="button"
                className="gallery-open"
                ref={galleryTrigger}
                aria-haspopup="dialog"
                onClick={() => setLightboxOpen(true)}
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
              {gallery.length > 1 && (
                <div className="piece-frames">
                  <button
                    type="button"
                    aria-label={pick({ en: 'Previous image', ar: 'الصورة السابقة' })}
                    onClick={() => setActiveImg((i) => (i + gallery.length - 1) % gallery.length)}
                  >
                    <Icon name="previous" size={16} />
                  </button>
                  {photoColor && photoColor.key !== color && (
                    <span className="frame-color">{pick(photoColor.name)}</span>
                  )}
                  <bdi dir="ltr" aria-live="polite" aria-atomic="true">
                    {activeImg + 1} / {gallery.length}
                  </bdi>
                  <button
                    type="button"
                    aria-label={pick({ en: 'Next image', ar: 'الصورة التالية' })}
                    onClick={() => setActiveImg((i) => (i + 1) % gallery.length)}
                  >
                    <Icon name="next" size={16} />
                  </button>
                </div>
              )}
              <div className="product-card-badges">
                {comingSoon && (
                  <Badge tone="limited">{pick({ en: 'Coming Soon', ar: 'قريباً' })}</Badge>
                )}
                {!comingSoon && confirmedProduct.availability === 'OutOfStock' && (
                  <Badge tone="sold">{t.badge.soldOut}</Badge>
                )}
                {!comingSoon && !soldOut && onSale && <Badge tone="sale">{t.badge.sale}</Badge>}
                {!comingSoon && !soldOut && !onSale && product.newArrival && (
                  <Badge tone="new">{t.badge.new}</Badge>
                )}
                {!comingSoon && !soldOut && !onSale && !product.newArrival && low && (
                  <Badge tone="limited">{t.badge.limited}</Badge>
                )}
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
            )}
          </div>

          {/* Info */}
          <div className="product-info">
            <ColorSelector
              colors={product.colors}
              value={color}
              onChange={(c) => {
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
            {!comingSoon && !soldOut && (
              <>
                {needsSize && (
                  <div className="size-block" ref={sizesRef}>
                    <div className="size-head">
                      <span className="variant-label">{t.common.size}</span>
                      {sizeGuideButton}
                    </div>
                    <SizeSelector
                      sizes={product.sizes}
                      value={size}
                      onChange={(s) => {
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

                {shownAvailability == null && (
                  <p className="stock-note stock-confirmation" role="status">
                    {notConfirmed}.{' '}
                    {pick({
                      en: 'Adding to your bag does not reserve it.',
                      ar: 'الإضافة للسلة ما تحجزش المنتج.',
                    })}
                  </p>
                )}
                {selectedVariant &&
                  verifiedQuantity === 0 &&
                  confirmedColor.availability === 'InStock' && (
                    <p className="stock-note">{chooseAnotherSize}</p>
                  )}
                {matchedVariant && low && <p className="stock-note">{t.product.lowStock}</p>}

                <PurchaseActions
                  quantity={qty}
                  onQuantityChange={setQty}
                  max={maxStock || 1}
                  onAdd={addToCart}
                  actionLabel={
                    !colorStock
                      ? confirmedColor.availability === 'OutOfStock'
                        ? t.badge.soldOut
                        : notConfirmed
                      : needsSize && !size
                        ? pick({ en: 'Select a size', ar: 'اختار المقاس' })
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

            {(comingSoon || soldOut) && sizeGuideButton}
            <p className="product-desc">{pick(product.description)}</p>

            {comingSoon && (
              <div className="soldout-block">
                <PurchaseActions
                  quantity={1}
                  showQuantity={false}
                  actionLabel={pick({ en: 'Coming soon', ar: 'قريباً' })}
                  onAdd={() => {}}
                  addDisabled
                  favorite={wishlist.has(product.id)}
                  onFavorite={toggleFavorite}
                />
              </div>
            )}

            {!comingSoon && soldOut && (
              <div className="soldout-block">
                <p
                  className={`stock-note${confirmedProduct.availability === 'OutOfStock' ? '' : ' stock-confirmation'}`}
                >
                  {confirmedProduct.availability === 'OutOfStock'
                    ? t.product.soldOut
                    : notConfirmed}
                </p>
                <PurchaseActions
                  quantity={1}
                  showQuantity={false}
                  actionLabel={
                    confirmedProduct.availability === 'OutOfStock' ? t.badge.soldOut : notConfirmed
                  }
                  onAdd={() => {}}
                  addDisabled
                  favorite={wishlist.has(product.id)}
                  onFavorite={toggleFavorite}
                />
                <Link to="/shop" className="btn-secondary block continue-shopping-link">
                  {t.common.continueShopping}
                </Link>
              </div>
            )}

            <div className="piece-tools">
              <button
                type="button"
                className={`compare-product${compare.has(product.id) ? ' active' : ''}`}
                disabled={compareFull}
                aria-pressed={compare.has(product.id)}
                onClick={() => {
                  if (!compare.has(product.id))
                    rememberChoice('compare', product.id, userId, color, size);
                  compare.toggle(product.id);
                }}
              >
                <Icon name={compare.has(product.id) ? 'check' : 'compare'} size={20} />
                {pick({
                  en: compareFull
                    ? 'Comparison is full'
                    : compare.has(product.id)
                      ? 'Remove from compare'
                      : 'Compare product',
                  ar: compareFull
                    ? 'قائمة المقارنة ممتلئة'
                    : compare.has(product.id)
                      ? 'إزالة من المقارنة'
                      : 'قارن المنتج',
                })}
              </button>

              <ShareButtons
                label={t.product.share}
                title={pick(product.name)}
                text={pick(product.description)}
              />
            </div>

            <div className="product-accordion">
              <Accordion items={details} />
            </div>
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
          <p className="size-guide-note">{pick(sizeUnitNote)}</p>
          <SizeGuideTable guide={guide} size={size} />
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

      <Recommendations current={product} excludedIds={[...related, ...recent].map((p) => p.id)} />

      {recent.length > 0 && (
        <section className="section">
          <div className="container">
            <h2 className="section-title">{t.product.recentlyViewed}</h2>
            <div className="product-grid">
              {recent.map((p) => (
                <ProductCard savedList="recent" key={p.id} product={p} />
              ))}
            </div>
          </div>
        </section>
      )}
    </>
  );
}
