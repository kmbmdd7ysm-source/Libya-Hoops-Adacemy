import Icon from '../icons/Icon';
import { useLanguage } from '../../context/LanguageContext';

export const SORT_OPTIONS = [
  'featured',
  'newest',
  'price-asc',
  'price-desc',
  'name-asc',
  'name-desc',
];

export function sortLabels(shop) {
  return {
    featured: shop.sortFeatured,
    newest: shop.sortNewest,
    'price-asc': shop.sortPriceAsc,
    'price-desc': shop.sortPriceDesc,
    'name-asc': shop.sortNameAsc,
    'name-desc': shop.sortNameDesc,
  };
}

export default function SortSelect({ value, onChange }) {
  const { t } = useLanguage();
  const labels = sortLabels(t.shop);
  return (
    <label className="sort-select">
      <span className="sr-only">{t.shop.sortBy}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={t.shop.sortBy}>
        {SORT_OPTIONS.map((o) => (
          <option key={o} value={o}>
            {labels[o]}
          </option>
        ))}
      </select>
      <Icon name="chevron" size={20} />
    </label>
  );
}
