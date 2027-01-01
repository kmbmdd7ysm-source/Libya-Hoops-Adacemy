import { editionFeed } from '../../utils/publicInventory';
import { storeCatalog } from '../../utils/storeCatalog';
import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { inventoryState, useCatalogInventory, stockOf } from '../../hooks/useCatalogInventory';
import {
  catalogPrice,
  productLink,
  savedChoice,
  rememberChoice,
  isUpcoming,
} from '../../utils/catalog';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';
import { useCart, cartKey } from '../../context/CartContext';
import { useWishlist } from '../../hooks/useWishlist';
import SmartImage from '../common/SmartImage';
import Price from '../common/Price';
import Badge from '../common/Badge';
import { ColorSwatch } from './VariantSelector';
import { useCompare } from '../../context/CompareContext';
import Icon from '../icons/Icon';

// A history entry keeps its swatch previews when the customer returns to that grid.
const previews = new Map();

/**
 * @typedef {{en: string, ar: string}} LocalizedText
 * @typedef {{key: string, name: LocalizedText, hex: string, image?: string, quoteSize?: string}} Swatch
 * @typedef {{
 *   id: string,
 *   slug: string,
 *   name: LocalizedText,
 *   alt: LocalizedText,
 *   price: number,
 *   compareAt?: number | null,
 *   colors: Swatch[],
 *   sizes: string[],
 *   variants: {color: string, size: string, sku: string, stock: number}[],
 *   lowStockThreshold?: number,
 *   newArrival?: boolean,
 *   bestSeller?: boolean,
 *   available?: boolean,
 *   comingSoon?: boolean,
 *   image: string | null,
 *   hoverImage?: string | null
 * }} CardProduct
 * @param {{
 *   product: CardProduct,
 *   eager?: boolean,
 *   displayColor?: string | null,
 *   editorial?: boolean,
 *   showNew?: boolean,
 *   choices?: Swatch[],
 *   preferredSize?: string,
 *   savedList?: 'favorites' | 'recent'
 * }} props
 */
export default function ProductCard({
  product: source,
  eager = false,
  displayColor = null,
  editorial = false,
  showNew = true,
  choices: filtered,
  preferredSize = '',
  savedList,
}) {
  const { t, pick } = useLanguage();
  const navigate = useNavigate();
  const inventory = useCatalogInventory();
  /** @type {CardProduct} */
  const product =
    (editionFeed(inventory) && storeCatalog(inventory).find((row) => row.id === source.id)) ||
    source;
  const choices = filtered ?? product.colors;
  const needsSelection = product.variants.length > 1;
  const { addItem } = useCart();
  const { has, toggle } = useWishlist();
  const userId = useAuth()?.user?.id;
  const remembered = savedList ? savedChoice(savedList, product.id, userId) : {};
  const initialColor = displayColor || remembered.color;
  const location = useLocation();
  const entryKey = location.state?.browseKey ?? location.key;
  const cardId = `${product.id}-${displayColor || 'default'}`;
  const previewKey = `${userId || 'guest'}:${entryKey}:${cardId}`;
  const [localChoice, setLocalChoice] = useState(null);
  const selection = localChoice?.key === previewKey ? localChoice : previews.get(previewKey);
  function selectColor(nextColor) {
    const choice = { key: previewKey, initial: initialColor, color: nextColor };
    previews.set(previewKey, choice);
    if (previews.size > 200) previews.delete(previews.keys().next().value);
    setLocalChoice(choice);
  }
  const requestedColor = selection?.initial === initialColor ? selection?.color : initialColor;
  const cardColor = choices.find((c) => c.key === requestedColor) || choices[0];
  const color = cardColor?.key;
  const requestedSize = preferredSize || (color === remembered.color ? remembered.size : '');
  const variants = product.variants.filter((v) => v.color === color);
  const size = variants.find((v) => v.size === requestedSize && stockOf(v, inventory) > 0)?.size;
  const comingSoon = isUpcoming(product);
  const unavailable = (choice) =>
    !comingSoon &&
    !product.variants.some(
      (v) =>
        v.color === choice.key &&
        (!choice.quoteSize || v.size === choice.quoteSize) &&
        stockOf(v, inventory) > 0,
    );
  const confirmed = inventoryState(inventory) === 'fresh';
  const soldOut = cardColor && unavailable(cardColor);

  const price = catalogPrice(product, inventory, color, size || cardColor?.quoteSize);
  const onSale = product.compareAt && product.compareAt > price;
  const units = variants.reduce((sum, v) => sum + stockOf(v, inventory), 0);
  const low = units > 0 && units <= (product.lowStockThreshold || 3);
  const badges = [
    [onSale, 'sale', t.badge.sale],
    [product.newArrival && showNew, 'new', t.badge.new],
    [low && !product.newArrival, 'limited', t.badge.limited],
    [product.bestSeller, 'best', t.badge.best],
  ];
  const badge = badges.find(([visible]) => visible);
  const to = productLink(product, color, size);
  const cardImage = cardColor?.image || product.image;
  const canBuy = !comingSoon && !soldOut;
  const offerQuickAction = canBuy && (!needsSelection || (savedList === 'favorites' && !size));
  const quickAdd = () => {
    if (soldOut || comingSoon) return;
    if (needsSelection) {
      navigate(to);
      return;
    }
    const variant = variants.find((v) => stockOf(v, inventory) > 0);
    if (!variant) return;
    addItem({
      key: cartKey('product', product.id, `${variant.color}-${variant.size}`),
      type: 'product',
      id: product.id,
      slug: product.slug,
      name: product.name,
      image: cardImage,
      price,
      size: variant.size,
      color: variant.color,
      sku: variant.sku,
      maxStock: stockOf(variant, inventory),
      colorName: cardColor?.name,
      href: productLink(product, variant.color, variant.size),
      quantity: 1,
    });
  };

  return (
    <article
      className={editorial ? 'product-card' : 'product-card catalog-tile'}
      data-color={color}
      data-catalog-entry={cardId}
    >
      <div className="product-card-media">
        <Link
          to={to}
          data-catalog-link="photo"
          aria-label={[pick(product.name), pick(cardColor?.name)].filter(Boolean).join(' · ')}
        >
          <SmartImage
            src={cardImage}
            alt={pick(product.alt)}
            width={900}
            height={1200}
            sizes="(min-width: 1040px) 25vw, (min-width: 700px) 33vw, 50vw"
            className="product-card-img product-card-img--main"
            eager={eager}
          />
          {product.colors.length === 1 && product.hoverImage && (
            <SmartImage
              src={product.hoverImage}
              alt=""
              width={900}
              height={1200}
              sizes="(min-width: 1040px) 25vw, (min-width: 700px) 33vw, 50vw"
              className="product-card-img product-card-img--hover"
            />
          )}
        </Link>
        {!editorial && !comingSoon && !soldOut && badge && (
          <div className="product-card-badges">
            <Badge tone={badge[1]}>{badge[2]}</Badge>
          </div>
        )}
        <button
          type="button"
          className={`wishlist-btn${has(product.id) ? ' active' : ''}`}
          onClick={() => {
            if (!has(product.id)) rememberChoice('favorites', product.id, userId, color, size);
            toggle(product.id);
          }}
          aria-pressed={has(product.id)}
          aria-label={has(product.id) ? t.a11y.removeWishlist : t.a11y.addWishlist}
        >
          <Icon name="heart" />
        </button>
      </div>
      <div className="product-card-body">
        <Link
          to={to}
          className={
            canBuy && !offerQuickAction ? 'product-card-name tile-choose' : 'product-card-name'
          }
          data-catalog-link="name"
        >
          {pick(product.name)}
        </Link>
        <div className="product-card-details">
          <div className="product-card-meta">
            {comingSoon ? (
              <span className="tile-status">{pick({ en: 'Coming soon', ar: 'قريباً' })}</span>
            ) : (
              <>
                <Price amount={price} compareAt={product.compareAt} size="sm" />
                {confirmed && soldOut && <span className="tile-status">{t.badge.soldOut}</span>}
              </>
            )}
            {!editorial && cardColor && (
              <span className="catalog-color-name" aria-live="polite">
                {pick(cardColor.name)}
              </span>
            )}
          </div>
          {!editorial && <CompareButton id={product.id} color={color} size={size} compact />}
        </div>
        {choices.length > 1 && (
          <div className="tile-colors" role="group" aria-label={t.common.color}>
            {choices.map((choice) => (
              <ColorSwatch
                key={choice.key}
                color={choice}
                unavailable={confirmed && (choice === cardColor ? soldOut : unavailable(choice))}
                onClick={() => selectColor(choice.key)}
                aria-pressed={color === choice.key}
              />
            ))}
          </div>
        )}
        {!editorial && offerQuickAction && (
          <button
            type="button"
            className="tile-choose"
            data-catalog-link="choose"
            onClick={quickAdd}
          >
            {needsSelection
              ? pick({ en: 'Choose options', ar: 'اختر الخيارات' })
              : t.common.quickAdd}
            <Icon name={needsSelection ? 'arrow' : 'plus'} size={18} />
          </button>
        )}
      </div>
    </article>
  );
}

export function CompareButton({ id, color, size, compact = false }) {
  const { pick } = useLanguage();
  const userId = useAuth()?.user?.id;
  const compare = useCompare();
  const selected = compare.has(id);
  const full = !selected && compare.count >= compare.max;
  const label = pick(
    full
      ? { en: 'Comparison is full', ar: 'قائمة المقارنة ممتلئة' }
      : selected
        ? { en: 'Remove from compare', ar: 'إزالة من المقارنة' }
        : { en: 'Compare product', ar: 'قارن المنتج' },
  );
  return (
    <button
      type="button"
      className={compact ? 'compare-btn' : 'compare-product'}
      disabled={full}
      title={label}
      aria-label={label}
      aria-pressed={selected}
      onClick={() => {
        if (!selected) rememberChoice('compare', id, userId, color, size);
        compare.toggle(id);
      }}
    >
      <Icon name={selected ? 'check' : 'compare'} size={20} />
      {!compact && (full || selected ? label : pick({ en: 'Compare', ar: 'قارن' }))}
    </button>
  );
}
