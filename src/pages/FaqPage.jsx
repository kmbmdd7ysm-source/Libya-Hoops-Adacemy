import { useSectionAnchor } from '../hooks/useSectionAnchor';
import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import Seo from '../components/common/Seo';
import ServiceHeading from '../components/common/ServiceHeading';
import Accordion from '../components/common/Accordion';
import EmptyState from '../components/common/EmptyState';
import { faqCategories, allFaqs } from '../data/faqs';

const destinations = {
  onlineTraining: ['/order-tracking', { en: 'Track your order', ar: 'تتبّع طلبك' }],
  registration: ['/events', { en: 'View events', ar: 'شوف الفعاليات' }],
  shipping: ['/shipping-returns', { en: 'Shipping and returns', ar: 'الشحن والإرجاع' }],
  returns: ['/refund-policy', { en: 'Refund policy', ar: 'سياسة الاسترداد' }],
  sizing: ['/size-guide', { en: 'Open the size guide', ar: 'افتح دليل المقاسات' }],
  orders: ['/contact?type=order', { en: 'Ask about an order', ar: 'استفسر عن طلب' }],
};

export default function FaqPage() {
  const { t, pick } = useLanguage();
  useSectionAnchor('faq-');

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: allFaqs.map((item) => ({
        '@type': 'Question',
        name: pick(item.q),
        acceptedAnswer: { '@type': 'Answer', text: pick(item.a) },
      })),
    },
  ];

  return (
    <>
      <Seo title={t.faq.title} description={t.faq.sub} path="/faq" jsonLd={jsonLd} />
      <ServiceHeading title={t.faq.title} />
      <section className="service-section">
        <div className="container">
          <nav
            className="faq-jump-nav"
            aria-label={pick({ en: 'FAQ categories', ar: 'تصنيفات الأسئلة الشائعة' })}
          >
            {faqCategories.map((cat) => (
              <a key={cat.key} href={`#faq-${cat.key}`}>
                {pick(cat.title)}
              </a>
            ))}
          </nav>
        </div>
        <div className="container faq-layout">
          {faqCategories.length > 0 ? (
            faqCategories.map((cat) => (
              <div key={cat.key} id={`faq-${cat.key}`} className="faq-category" tabIndex={-1}>
                <h2 className="section-title">{pick(cat.title)}</h2>
                <Accordion
                  items={cat.items.map((item) => ({
                    title: pick(item.q),
                    content: (
                      <>
                        <p>{pick(item.a)}</p>
                        {destinations[cat.key] && (
                          <Link
                            className="inline-link faq-answer-link"
                            to={destinations[cat.key][0]}
                          >
                            {pick(destinations[cat.key][1])}
                          </Link>
                        )}
                      </>
                    ),
                  }))}
                />
              </div>
            ))
          ) : (
            <EmptyState
              icon="help"
              message={t.faq.empty}
              action={{ label: t.common.contactUs, to: '/contact' }}
            />
          )}
        </div>
        <div className="container faq-contact">
          <Link className="inline-link" to="/contact">
            {t.common.contactUs}
          </Link>
        </div>
      </section>
    </>
  );
}
