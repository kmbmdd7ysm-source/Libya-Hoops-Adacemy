import { useLanguage } from '../../context/LanguageContext';
import { useCommerce } from '../../context/CommerceContext';

// Consistent price display with optional compare-at (strikethrough).
/** @param {{ amount: number | null, compareAt?: number | null, size?: 'sm' | 'md' | 'lg' }} props */
export default function Price({ amount, compareAt, size = 'md' }) {
  const { lang } = useLanguage();
  const { format } = useCommerce();
  const onSale = amount != null && compareAt && compareAt > amount;
  return (
    <span className={`price price--${size}`} dir="ltr">
      <span className={onSale ? 'price-now price-now--sale' : 'price-now'}>
        {amount == null
          ? lang === 'ar'
            ? 'السعر غير متاح'
            : 'Price unavailable'
          : format(amount, lang)}
      </span>
      {onSale && <span className="price-was">{format(compareAt, lang)}</span>}
    </span>
  );
}
