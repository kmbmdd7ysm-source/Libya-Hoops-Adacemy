import { useCommerce } from '../../context/CommerceContext';
import { useLanguage } from '../../context/LanguageContext';
import { formatMoney } from '../../services/money';
import Price from '../common/Price';

function PlanPrice({ price, compareAt, pending, size }) {
  const { lang, pick } = useLanguage();
  const { convert, currency } = useCommerce();
  // Convert both totals first so a saving matches the displayed, rounded prices.
  const before = compareAt > price ? convert(compareAt) : null;
  const now = price == null ? null : convert(price);
  const saving = before != null && now != null ? before - now : 0;
  return (
    <span className="training-plan-price">
      <Price amount={price} compareAt={compareAt} pending={pending} size={size} />
      {saving > 0 && (
        <small className="option-saving">
          {pick({ en: 'Save', ar: 'وفّر' })} <bdi>{formatMoney(saving, currency, lang)}</bdi>
        </small>
      )}
    </span>
  );
}

export default function TrainingPlanSelector({ program, selected, plan, onSelect, pending }) {
  const { pick } = useLanguage();
  const { duration, price, compareAt, sessions } = plan;
  const flight = program.id === 'ot10';
  return (
    <>
      {program.purchaseOptions?.length > 0 && (
        <fieldset className="training-purchase-options">
          <legend>{pick({ en: 'Choose a plan', ar: 'اختر مدة البرنامج' })}</legend>
          {program.purchaseOptions.map((option) => {
            const checked = selected?.id === option.id;
            return (
              <label
                key={option.id}
                className={`training-purchase-option${checked ? ' active' : ''}`}
              >
                <input
                  type="radio"
                  name="training-access-plan"
                  value={option.id}
                  checked={checked}
                  onChange={() => onSelect(option.id)}
                />
                <bdi>{pick(option.duration || option.label)}</bdi>{' '}
                <PlanPrice
                  price={option.price}
                  compareAt={option.compareAt}
                  pending={pending}
                  size="md"
                />
              </label>
            );
          })}
        </fieldset>
      )}
      {/* Announce a newly selected total without printing a second copy of the row. */}
      <div
        className={`training-active-price${selected && !flight ? ' sr-only' : ''}`}
        aria-live="polite"
        aria-atomic="true"
      >
        <div className={selected ? 'sr-only' : 'training-flat-price'}>
          <span>
            <span className={duration ? 'sr-only' : undefined}>
              {pick({ en: 'Plan total', ar: 'سعر الخطة' })}{' '}
            </span>
            {duration && <bdi>{pick(duration)}</bdi>}
          </span>
          {selected ? (
            <Price amount={price} pending={pending} />
          ) : (
            <PlanPrice price={price} compareAt={compareAt} pending={pending} size="lg" />
          )}
        </div>
        {flight && (
          <p className="training-access-period">
            {selected?.id === 'annual'
              ? pick({
                  en: `Full program · ${sessions} sessions`,
                  ar: `البرنامج الكامل · ${sessions} حصة`,
                })
              : pick({
                  en: 'One month of access. The phases below cover the full program.',
                  ar: 'وصول لمدة شهر واحد. تعرض المراحل أدناه البرنامج الكامل.',
                })}
          </p>
        )}
      </div>
    </>
  );
}
