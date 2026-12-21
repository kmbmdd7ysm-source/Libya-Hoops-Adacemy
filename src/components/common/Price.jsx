import { useLanguage } from '../../context/LanguageContext';
import { useCommerce } from '../../context/CommerceContext';

// Consistent price display with optional compare-at (strikethrough).
/** @param {{ amount: number | null, compareAt?: number | null, pending?: boolean, size?: 'sm' | 'md' | 'lg' }} props */
export default function Price({ amount, compareAt, size = 'md', pending = false }) {
  const { lang } = useLanguage();
  const { format } = useCommerce();
  if (pending && amount == null)
    return (
      <span className={`price price--${size} price--pending`} aria-busy="true">
        <span className="sr-only">{lang === 'ar' ? 'جارٍ تحميل السعر…' : 'Loading price…'}</span>
      </span>
    );
  const onSale = amount != null && compareAt != null && compareAt > amount;
  return (
    <span className={`price price--${size}`} dir="ltr">
      <span className={onSale ? 'price-now price-now--sale' : 'price-now'}>
        {amount == null
          ? lang === 'ar'
            ? 'السعر غير متاح'
            : 'Price unavailable'
          : format(amount, lang)}
      </span>
      {onSale && (
        <>
          <span className="sr-only">{lang === 'ar' ? 'السعر السابق' : 'Previous price'} </span>
          <span className="price-was">{format(compareAt, lang)}</span>
        </>
      )}
    </span>
  );
}
