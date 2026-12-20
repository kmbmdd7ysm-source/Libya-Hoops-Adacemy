import Icon from '../icons/Icon';
import QuantitySelector from '../common/QuantitySelector';
import { useLanguage } from '../../context/LanguageContext';

/**
 * @typedef {(
 *   {showQuantity?: true, onQuantityChange: (next: number) => void} |
 *   {showQuantity: false, onQuantityChange?: never}
 * )} QuantityControls
 * @typedef {(
 *   {onAdd: () => void, addDisabled?: boolean} |
 *   {addDisabled: true, onAdd?: never}
 * )} PurchaseControl
 * @param {QuantityControls & PurchaseControl & {
 *   quantity: number,
 *   min?: number,
 *   max?: number,
 *   actionLabel?: string,
 *   adding?: boolean,
 *   favorite: boolean,
 *   onFavorite: () => void
 * }} props
 */
export default function PurchaseActions({
  quantity,
  onQuantityChange,
  min = 1,
  max = 99,
  showQuantity = true,
  onAdd,
  actionLabel,
  addDisabled = false,
  adding = false,
  favorite,
  onFavorite,
}) {
  const { pick } = useLanguage();
  return (
    <div className="purchase-actions" data-testid="purchase-actions">
      {showQuantity && (
        <div className="quantity-row">
          <span className="variant-label">{pick({ en: 'Quantity', ar: 'الكمية' })}</span>
          <QuantitySelector value={quantity} onChange={onQuantityChange} min={min} max={max} />
        </div>
      )}
      <button
        type="button"
        className="btn-primary block add-btn purchase-primary"
        onClick={onAdd}
        disabled={addDisabled || adding || typeof onAdd !== 'function'}
        aria-busy={adding}
      >
        {adding
          ? pick({ en: 'Adding…', ar: 'جارٍ الإضافة…' })
          : (actionLabel ?? pick({ en: 'Add to bag', ar: 'أضف للحقيبة' }))}
      </button>
      <button
        type="button"
        className={`btn-secondary block favorite-product${favorite ? ' active' : ''}`}
        aria-label={pick({
          en: favorite ? 'Remove from favorites' : 'Save to favorites',
          ar: favorite ? 'إزالة من المفضلة' : 'احفظ في المفضلة',
        })}
        aria-pressed={Boolean(favorite)}
        onClick={onFavorite}
      >
        <span>
          {pick({
            en: favorite ? 'Saved' : 'Save to favorites',
            ar: favorite ? 'في المفضلة' : 'احفظ في المفضلة',
          })}
        </span>
        <Icon name="heart" size={24} />
      </button>
    </div>
  );
}
