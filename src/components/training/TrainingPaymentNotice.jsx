import { useLanguage } from '../../context/LanguageContext';

export default function TrainingPaymentNotice({ children }) {
  const { pick } = useLanguage();

  return (
    <div className="notice notice--info" role="status" data-testid="training-payment-unavailable">
      <p>
        <strong>
          {pick({
            en: 'Online training payments are not available yet.',
            ar: 'الدفع للتدريب أونلاين مش متاح توا.',
          })}
        </strong>
      </p>
      <p>
        {pick({
          en: 'You can browse the plans, but purchases are not open yet.',
          ar: 'تقدر تشوف البرامج، لكن الشراء مش مفتوح توا.',
        })}
      </p>
      {children}
    </div>
  );
}
