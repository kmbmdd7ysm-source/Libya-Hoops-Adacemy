import { useLanguage } from '../../context/LanguageContext';

/** @param {{ children?: import('react').ReactNode }} props */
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
      {children}
    </div>
  );
}
