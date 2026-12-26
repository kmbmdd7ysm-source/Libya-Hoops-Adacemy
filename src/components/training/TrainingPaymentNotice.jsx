import { useCommerce } from '../../context/CommerceContext';
import CountrySelect from '../common/CountrySelect';
import { useLanguage } from '../../context/LanguageContext';

/** @param {{ children?: import('react').ReactNode, catalog?: boolean, correctCountry?: boolean }} props */
export default function TrainingPaymentNotice({
  children,
  catalog = false,
  correctCountry = false,
}) {
  const { pick, t } = useLanguage();
  const { countryCode, setCountryCode } = useCommerce();
  if (correctCountry) {
    return (
      <div className="notice notice--info" data-testid="training-payment-unavailable">
        <p role="status" id="training-country-note">
          {pick({
            en: 'Local payment requires an address in Libya. Check your country.',
            ar: 'الدفع المحلي يتطلب عنوانًا داخل ليبيا. تأكد من البلد المحدد.',
          })}
        </p>
        <div className="field">
          <label htmlFor="training-country">{t.checkout.country}</label>
          <CountrySelect
            aria-describedby="training-country-note"
            id="training-country"
            value={countryCode}
            onChange={setCountryCode}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="notice notice--info" role="status" data-testid="training-payment-unavailable">
      <p>
        <strong>
          {catalog
            ? pick({
                en: 'Payment is currently unavailable for the plans shown.',
                ar: 'الدفع غير متاح حاليًا للخطط المعروضة.',
              })
            : pick({
                en: 'Payment is currently unavailable for this plan.',
                ar: 'الدفع غير متاح حاليًا لهذه الخطة.',
              })}
        </strong>
      </p>
      {children}
    </div>
  );
}
