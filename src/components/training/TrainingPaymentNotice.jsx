import { useLanguage } from '../../context/LanguageContext';

/** @param {{ children?: import('react').ReactNode }} props */
export default function TrainingPaymentNotice({ children }) {
  const { pick } = useLanguage();

  return (
    <div className="notice notice--info" role="status" data-testid="training-payment-unavailable">
      <p>
        <strong>
          {pick({
            en: 'Payment is not available yet for this selection.',
            ar: 'الدفع مش متاح توا لهذا الاختيار.',
          })}
        </strong>
      </p>
      {children}
    </div>
  );
}
