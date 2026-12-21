import { useCart } from '../../context/CartContext';
import { useCommerce } from '../../context/CommerceContext';
import { useLanguage } from '../../context/LanguageContext';
import { getLibyaFreeShippingProgress, SHIPPING_MESSAGES } from '../../config/shipping';

export default function BagDelivery() {
  const { lang, pick } = useLanguage();
  const { countryCode, format, rateReady } = useCommerce();
  const { hasPhysical, items, subtotal, offersPending, inventoryMismatch } = useCart();
  if (inventoryMismatch) {
    return (
      <p className="notice notice--info" role="status">
        {pick({
          en: 'Stock has changed. Review the quantities in your bag before checkout.',
          ar: 'تغيّر المخزون. راجع الكميات في حقيبتك قبل إتمام الطلب.',
        })}
      </p>
    );
  }
  if (!hasPhysical) {
    const event = items.some((item) => item.type === 'event');
    const training = items.some((item) => item.type === 'training');
    return (
      <p className="bag-delivery">
        {event
          ? training
            ? pick({
                en: 'Digital training delivery and event registration confirmation',
                ar: 'توصيل التدريب رقمياً وتأكيد تسجيل الفعالية',
              })
            : pick({ en: 'Event registration confirmation', ar: 'تأكيد تسجيل الفعالية' })
          : pick(SHIPPING_MESSAGES.digitalDelivery)}
      </p>
    );
  }
  if (countryCode !== 'LY' || subtotal == null || offersPending || rateReady === false) return null;
  const progress = getLibyaFreeShippingProgress(subtotal);
  return (
    <div className="freeship-note" role="status">
      <p>
        {progress.eligible ? (
          pick(SHIPPING_MESSAGES.unlocked)
        ) : (
          <>
            {pick({ en: 'Add', ar: 'أضف' })} <bdi>{format(progress.remainingUsd, lang)}</bdi>{' '}
            {pick(SHIPPING_MESSAGES.progress)}
          </>
        )}
      </p>
      <div className="freeship-track" aria-hidden="true">
        <span style={{ width: `${progress.progressPercent}%` }} />
      </div>
    </div>
  );
}
