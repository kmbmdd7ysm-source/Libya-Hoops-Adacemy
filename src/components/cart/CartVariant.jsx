import { useLanguage } from '../../context/LanguageContext';
import { getCartColorName } from '../../data/products';

export default function CartVariant({ item }) {
  const { t, pick } = useLanguage();
  if (item.type !== 'product') return null;
  const color = pick(getCartColorName(item));
  const size = item.size === 'OS' ? '' : item.size;
  if (!color && !size) return null;

  return (
    <div className="cart-variant">
      {size && (
        <span className="cart-line-variant">
          {t.common.size}: <bdi>{size}</bdi>
        </span>
      )}
      {color && (
        <span className="cart-line-variant">
          {t.common.color}: <bdi>{color}</bdi>
        </span>
      )}
    </div>
  );
}
