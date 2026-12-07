import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import Seo from '../components/common/Seo';
import PageHero from '../components/common/PageHero';
import Breadcrumbs from '../components/common/Breadcrumbs';
import Accordion from '../components/common/Accordion';
import EmptyState from '../components/common/EmptyState';
import { faqCategories, allFaqs } from '../data/faqs';

export default function FaqPage() {
  const { t, pick } = useLanguage();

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
      <PageHero journey label={t.faq.label} title={t.faq.title} description={t.faq.sub}>
        <a href="#faq-topics" className="btn-primary">
          {pick({ en: 'Find an answer', ar: 'دور على إجابة' })}
        </a>
        <Link to="/contact" className="support-hero-link">
          {t.common.contactUs}
        </Link>
      </PageHero>
      <div className="container">
        <Breadcrumbs items={[{ label: t.faq.title }]} />
      </div>

      <section id="faq-topics" className="section support-journey">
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
                    content: <p>{pick(item.a)}</p>,
                  }))}
                />
              </div>
            ))
          ) : (
            <EmptyState
              message={t.faq.empty}
              action={{ label: t.common.contactUs, to: '/contact' }}
            />
          )}
        </div>
        <div className="container">
          <aside className="support-next-step">
            <div>
              <h2 className="support-content-heading">
                {pick({ en: 'Still need help?', ar: 'ما زلت تحتاج مساعدة؟' })}
              </h2>
              <p>
                {pick({
                  en: 'Send a message or check an existing order.',
                  ar: 'ابعث رسالة أو تابع طلبك.',
                })}
              </p>
            </div>
            <div className="button-row">
              <Link className="btn-primary" to="/contact">
                {t.common.contactUs}
              </Link>
              <Link className="btn-secondary" to="/order-tracking">
                {t.nav.orderTracking}
              </Link>
            </div>
          </aside>
        </div>
      </section>
    </>
  );
}
