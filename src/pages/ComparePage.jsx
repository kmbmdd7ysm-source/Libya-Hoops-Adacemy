import { useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useCatalogInventory, stockOf } from '../hooks/useCatalogInventory';
import { catalogPrice, savedChoice, productLink, isUpcoming } from '../utils/catalog';
import { getCategory } from '../data/categories';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useCompare } from '../context/CompareContext';
import { storeCatalog } from '../utils/storeCatalog';
import { useLanguage } from '../context/LanguageContext';
import { useCart, cartKey } from '../context/CartContext';
import ClearListDialog from '../components/common/ClearListDialog';
import Seo from '../components/common/Seo';
import Price from '../components/common/Price';
import { getCompareAction } from '../utils/productOptions';
import Icon from '../components/icons/Icon';
import SmartImage from '../components/common/SmartImage';
export default function ComparePage() {
  const c = useCompare(),
    { pick, dir } = useLanguage(),
    { addItem } = useCart(),
    navigate = useNavigate(),
    location = useLocation();
  const stock = useCatalogInventory();
  const products = storeCatalog(stock);
  const userId = useAuth()?.user?.id;
  const [differences, setDifferences] = useState(false);
  const list = c.ids.map((id) => products.find((p) => p.id === id)).filter(Boolean);
  const [confirmClear, setConfirmClear] = useState(false);
  const clearTrigger = useRef(null);
  const heading = useRef(null);
  const title = pick({ en: 'Compare products', ar: 'مقارنة المنتجات' });

  function navigateColumns(event) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const step = (event.key === 'ArrowRight' ? 1 : -1) * (dir === 'rtl' ? -1 : 1);
    const buttons = [...event.currentTarget.closest('tr').querySelectorAll('.compare-remove')];
    const adjacent = buttons[buttons.indexOf(event.currentTarget) + step];
    if (adjacent) {
      event.preventDefault();
      adjacent.focus();
      adjacent.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  }

  function removeProduct(event, id) {
    const buttons = [...event.currentTarget.closest('tr').querySelectorAll('.compare-remove')];
    const index = buttons.indexOf(event.currentTarget);
    const next = buttons[index + 1] || buttons[index - 1] || heading.current;
    c.remove(id);
    requestAnimationFrame(() => next?.focus());
  }
  const separator = dir === 'rtl' ? '، ' : ', ';
  const rows = [
    [pick({ en: 'Category', ar: 'الفئة' }), (p) => pick(getCategory(p.category)?.name)],
    [pick({ en: 'Collection', ar: 'المجموعة' }), (p) => p.collection],
    [
      pick({ en: 'Colors', ar: 'الألوان' }),
      (p) => p.colors?.map((x) => pick(x.name)).join(separator),
    ],
    [
      pick({ en: 'Sizes', ar: 'المقاسات' }),
      (p) =>
        p.sizes
          ?.map((size) =>
            size === 'One Size' || size === 'OS' ? pick({ en: 'One size', ar: 'مقاس واحد' }) : size,
          )
          .join(separator),
    ],
    [pick({ en: 'Material', ar: 'الخامة' }), (p) => pick(p.material)],
    [pick({ en: 'Fit', ar: 'القَصّة' }), (p) => pick(p.fit)],
    [
      pick({ en: 'Availability', ar: 'التوفر' }),
      (p) =>
        isUpcoming(p)
          ? pick({ en: 'Coming soon', ar: 'قريباً' })
          : getCompareAction(p, stock).type === 'unavailable'
            ? pick({ en: 'Sold out', ar: 'نفدت الكمية' })
            : pick({ en: 'In stock', ar: 'متوفر' }),
    ],
    [pick({ en: 'Features', ar: 'المزايا' }), (p) => (pick(p.features) || []).join(' · ')],
  ];
  return (
    <>
      <Seo title={title} path="/compare" />
      <section className="section compare-page">
        <div className="container">
          <div className="compare-head">
            <h1 ref={heading} tabIndex={-1}>
              {title}
            </h1>
            {list.length > 0 && (
              <span className="compare-count" role="status">
                {pick({
                  en: `${list.length} selected`,
                  ar: `عدد المنتجات المختارة ${list.length}`,
                })}
              </span>
            )}
            {list.length > 0 && (
              <button
                className="filters-clear"
                type="button"
                ref={clearTrigger}
                aria-haspopup="dialog"
                onClick={() => setConfirmClear(true)}
              >
                {pick({ en: 'Clear all', ar: 'مسح الكل' })}
              </button>
            )}
          </div>
          {list.length > 1 && (
            <label className="compare-differences">
              <input
                type="checkbox"
                checked={differences}
                onChange={(e) => setDifferences(e.target.checked)}
              />
              {pick({ en: 'Show differences only', ar: 'عرض الاختلافات فقط' })}
            </label>
          )}
          {!list.length ? (
            <div className="empty-state">
              <Icon name="compare" size={24} />
              <h2>{pick({ en: 'No products selected', ar: 'لم تختر منتجات' })}</h2>
              <p>
                {pick({
                  en: 'Select the compare icon on two products to see their differences.',
                  ar: 'اختر رمز المقارنة على منتجين لعرض الفروق بينهما.',
                })}
              </p>
              <Link className="btn-primary" to="/shop">
                {pick({ en: 'Browse shop', ar: 'تصفح المتجر' })}
              </Link>
            </div>
          ) : (
            <div
              className="compare-scroll"
              role="region"
              aria-label={pick({
                en: 'Product comparison table; scroll horizontally for more products',
                ar: 'جدول مقارنة المنتجات؛ مرر أفقياً لرؤية المزيد من المنتجات',
              })}
            >
              <table className="compare-table">
                <thead>
                  <tr>
                    <th scope="col">
                      <span className="sr-only">{pick({ en: 'Product', ar: 'المنتج' })}</span>
                    </th>
                    {list.map((p) => {
                      const choice = savedChoice('compare', p.id, userId);
                      const color = p.colors.find((v) => v.key === choice.color);
                      const image = color?.image || p.image;
                      const to = productLink(p, color?.key, choice.size);
                      const upcoming = isUpcoming(p);
                      const price = catalogPrice(p, stock, color?.key, choice.size);
                      const action = getCompareAction(p, stock);
                      const label =
                        action.type === 'choose-options'
                          ? pick({ en: 'Choose options', ar: 'اختر الخيارات' })
                          : action.type === 'unavailable'
                            ? pick({ en: 'Unavailable', ar: 'غير متوفر' })
                            : pick({ en: 'Add to bag', ar: 'أضف للحقيبة' });
                      return (
                        <th scope="col" key={p.id}>
                          <div className="compare-item">
                            <button
                              className="icon-btn compare-remove"
                              onKeyDown={navigateColumns}
                              onClick={(event) => removeProduct(event, p.id)}
                              aria-label={pick({
                                en: `Remove ${pick(p.name)} from comparison`,
                                ar: `إزالة ${pick(p.name)} من المقارنة`,
                              })}
                            >
                              <Icon name="close" size={20} />
                            </button>
                            <Link to={to}>
                              <SmartImage
                                src={image}
                                alt=""
                                width={1000}
                                height={1250}
                                sizes="(min-width: 900px) 260px, 44vw"
                              />
                              <bdi>{pick(p.name)}</bdi>
                            </Link>
                            {color && (
                              <span className="catalog-color-name">{pick(color.name)}</span>
                            )}
                            {!upcoming && <Price amount={price} compareAt={p.compareAt} />}
                            <button
                              className={
                                action.type === 'choose-options' ? 'btn-secondary' : 'btn-primary'
                              }
                              disabled={action.type === 'unavailable'}
                              aria-label={`${label}: ${pick(p.name)}`}
                              onClick={() => {
                                if (action.type === 'choose-options') {
                                  navigate(to, {
                                    state: { from: location.pathname, compareIds: c.ids },
                                  });
                                  return;
                                }
                                const v = action.variant;
                                if (!v) return;
                                addItem({
                                  key: cartKey('product', p.id, `${v.color}-${v.size}`),
                                  type: 'product',
                                  id: p.id,
                                  slug: p.slug,
                                  name: p.name,
                                  image,
                                  colorName: p.colors.find((vColor) => vColor.key === v.color)
                                    ?.name,
                                  price: catalogPrice(p, stock, v.color, v.size),
                                  size: v.size,
                                  color: v.color,
                                  sku: v.sku,
                                  maxStock: stockOf(v, stock),
                                  href: productLink(p, v.color, v.size),
                                  quantity: 1,
                                });
                              }}
                            >
                              {upcoming ? pick({ en: 'Coming soon', ar: 'قريباً' }) : label}
                            </button>
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([label, get]) => {
                    const vals = list.map(get);
                    if (vals.every((v) => !v)) return null;
                    const diff = new Set(vals.map((v) => JSON.stringify(v))).size > 1;
                    if (list.length > 1 && differences && !diff) return null;
                    return (
                      <tr className={diff ? 'is-different' : ''} key={label}>
                        <th scope="row">{label}</th>
                        {vals.map((v, i) => (
                          <td key={i}>
                            <bdi>{v || '—'}</bdi>
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
      <ClearListDialog
        open={confirmClear}
        triggerRef={clearTrigger}
        onClose={() => setConfirmClear(false)}
        title={pick({ en: 'Clear comparison?', ar: 'مسح قائمة المقارنة؟' })}
        description={pick({
          en: 'This removes all products from your comparison.',
          ar: 'ستُزال جميع المنتجات من قائمة المقارنة.',
        })}
        action={pick({ en: 'Clear comparison', ar: 'مسح المقارنة' })}
        onConfirm={() => {
          c.clear();
          setDifferences(false);
          setConfirmClear(false);
          requestAnimationFrame(() => heading.current?.focus());
        }}
      />
    </>
  );
}
