import { useLanguage } from '../../context/LanguageContext';

/** @param {{ children?: import('react').ReactNode, catalog?: boolean }} props */
export default function TrainingPaymentNotice({ children, catalog = false }) {
  const { pick } = useLanguage();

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
