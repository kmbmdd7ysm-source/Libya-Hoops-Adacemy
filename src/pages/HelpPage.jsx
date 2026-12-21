import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Seo from '../components/common/Seo';
import ServiceHeading from '../components/common/ServiceHeading';
import { useLanguage } from '../context/LanguageContext';
import { normalizeSearchText } from '../utils/search';
import Icon from '../components/icons/Icon';

const HELP_TOPICS = [
  {
    id: 'returns',
    title: { en: 'Returns & Exchanges', ar: 'الإرجاع والاستبدال' },
    summary: {
      en: 'Check return conditions, exchanges and refunds before sending an item back.',
      ar: 'راجع شروط الإرجاع والاستبدال واسترداد المبلغ قبل إعادة أي قطعة.',
    },
    keywords: {
      en: ['return', 'exchange', 'refund', 'damaged item'],
      ar: ['إرجاع', 'استبدال', 'استرداد', 'منتج تالف'],
    },
    links: [
      { to: '/shipping-returns', label: { en: 'Shipping & Returns', ar: 'الشحن والإرجاع' } },
      { to: '/refund-policy', label: { en: 'Refund Policy', ar: 'سياسة الاسترداد' } },
    ],
  },
  {
    id: 'shipping',
    title: { en: 'Shipping & Delivery', ar: 'الشحن والتوصيل' },
    summary: {
      en: 'Check delivery options or track an order you have already placed.',
      ar: 'راجع خيارات التوصيل أو تتبّع طلبك.',
    },
    keywords: {
      en: ['shipping', 'delivery', 'arrival', 'tracking'],
      ar: ['شحن', 'توصيل', 'وصول', 'تتبع'],
    },
    links: [
      { to: '/shipping-returns', label: { en: 'Shipping & Returns', ar: 'الشحن والإرجاع' } },
      { to: '/order-tracking', label: { en: 'Order Tracking', ar: 'تتبع الطلب' } },
    ],
  },
  {
    id: 'orders',
    title: { en: 'Orders & Payment', ar: 'الطلبات والدفع' },
    summary: {
      en: 'Track a guest order with its number and checkout email, or open your account orders.',
      ar: 'تتبّع طلبك برقم الطلب والبريد الإلكتروني المستخدم عند الشراء، أو راجع طلباتك في حسابك.',
    },
    keywords: {
      en: ['order', 'payment', 'cash on delivery', 'my orders', 'track'],
      ar: ['طلب', 'دفع', 'الدفع عند الاستلام', 'طلباتي', 'تتبع'],
    },
    links: [
      { to: '/order-tracking', label: { en: 'Order Tracking', ar: 'تتبع الطلب' } },
      { to: '/checkout', label: { en: 'Checkout', ar: 'إتمام الطلب' } },
      { to: '/account', label: { en: 'Account', ar: 'الحساب' } },
    ],
  },
  {
    id: 'shopping',
    title: { en: 'Shopping', ar: 'التسوق' },
    summary: {
      en: 'Find your size, save a favorite or compare pieces before adding to your bag.',
      ar: 'اختر مقاسك واحفظ القطع في المفضلة أو قارن بينها قبل إضافتها إلى الحقيبة.',
    },
    keywords: {
      en: ['shop', 'variant', 'cart', 'favorites', 'compare', 'size'],
      ar: ['متجر', 'خيار', 'سلة', 'مفضلة', 'مقارنة', 'مقاس'],
    },
    links: [
      { to: '/shop', label: { en: 'Shop', ar: 'المتجر' } },
      { to: '/size-guide', label: { en: 'Size Guide', ar: 'دليل المقاسات' } },
      { to: '/favorites', label: { en: 'Favorites', ar: 'المفضلة' } },
      { to: '/compare', label: { en: 'Compare', ar: 'المقارنة' } },
    ],
  },
  {
    id: 'programs',
    title: { en: 'Programs & Registration', ar: 'البرامج والتسجيل' },
    summary: {
      en: 'Find online training, on-court programs and upcoming events.',
      ar: 'اكتشف التدريب أونلاين والبرامج الحضورية والفعاليات القادمة.',
    },
    keywords: {
      en: ['program', 'registration', 'event', 'training'],
      ar: ['برنامج', 'تسجيل', 'فعالية', 'تدريب'],
    },
    links: [
      { to: '/programs', label: { en: 'Programs', ar: 'البرامج' } },
      { to: '/events', label: { en: 'Events', ar: 'الفعاليات' } },
      { to: '/online-training', label: { en: 'Online Training', ar: 'التدريب أونلاين' } },
      { to: '/faq', label: { en: 'Frequently Asked Questions', ar: 'الأسئلة الشائعة' } },
    ],
  },
  {
    id: 'account',
    title: { en: 'Account & Privacy', ar: 'الحساب والخصوصية' },
    summary: {
      en: 'Manage your account details, addresses and privacy settings.',
      ar: 'عدّل بيانات حسابك وعناوينك وراجع إعدادات الخصوصية.',
    },
    keywords: {
      en: ['account', 'sign in', 'privacy', 'saved details'],
      ar: ['حساب', 'تسجيل الدخول', 'خصوصية', 'بيانات محفوظة'],
    },
    links: [
      { to: '/account', label: { en: 'Account', ar: 'الحساب' } },
      { to: '/privacy-policy', label: { en: 'Privacy Policy', ar: 'سياسة الخصوصية' } },
      { to: '/terms', label: { en: 'Terms & Conditions', ar: 'الشروط والأحكام' } },
    ],
  },
  {
    id: 'product',
    title: { en: 'Product & Size Help', ar: 'مساعدة المنتجات والمقاسات' },
    summary: {
      en: 'Use the size guide or send us a question about a piece.',
      ar: 'راجع دليل المقاسات أو تواصل معنا بخصوص قطعة.',
    },
    keywords: {
      en: ['product', 'size', 'fit', 'measurement', 'variant'],
      ar: ['منتج', 'مقاس', 'قياس', 'ملاءمة', 'خيار'],
    },
    links: [
      { to: '/size-guide', label: { en: 'Size Guide', ar: 'دليل المقاسات' } },
      { to: '/shop', label: { en: 'Shop', ar: 'المتجر' } },
      { to: '/contact', label: { en: 'Contact Us', ar: 'تواصل معنا' } },
    ],
  },
  {
    id: 'contact',
    title: { en: 'Contact Support', ar: 'التواصل مع الدعم' },
    summary: {
      en: 'Contact the academy about an order, a program or your account.',
      ar: 'تواصل مع الأكاديمية بخصوص طلب أو برنامج أو حسابك.',
    },
    keywords: {
      en: ['contact', 'support', 'message', 'question'],
      ar: ['تواصل', 'دعم', 'رسالة', 'سؤال'],
    },
    links: [{ to: '/contact', label: { en: 'Contact Us', ar: 'تواصل معنا' } }],
  },
];

export { HELP_TOPICS };

export default function HelpPage() {
  const { pick, lang } = useLanguage();
  const [params, setParams] = useSearchParams();
  const query = params.get('q') || '';
  const setQuery = (value) => {
    const next = new URLSearchParams(params);
    if (value) next.set('q', value);
    else next.delete('q');
    setParams(next, { replace: true });
  };
  const [open, setOpen] = useState('');
  const normalizedQuery = normalizeSearchText(query);
  const filtered = useMemo(
    () =>
      HELP_TOPICS.filter((topic) => {
        if (!normalizedQuery) return true;
        const haystack = [
          topic.title.en,
          topic.title.ar,
          topic.summary.en,
          topic.summary.ar,
          ...(topic.keywords.en || []),
          ...(topic.keywords.ar || []),
          ...topic.links.flatMap((link) => [link.label.en, link.label.ar]),
        ].join(' ');
        return normalizeSearchText(haystack).includes(normalizedQuery);
      }),
    [normalizedQuery, lang],
  );

  return (
    <>
      <Seo
        title={pick({ en: 'Help', ar: 'المساعدة' })}
        description={pick({
          en: 'Support for orders, shopping, programs and accounts.',
          ar: 'دعم للطلبات والتسوق والبرامج والحسابات.',
        })}
        path="/help"
      />
      <ServiceHeading
        to={null}
        title={pick({ en: 'How can we help?', ar: 'كيف يمكننا مساعدتك؟' })}
      />
      <section className="service-section help-page">
        <div className="container narrow">
          <div className="help-search" role="search">
            <label className="sr-only" htmlFor="help-search-input">
              {pick({ en: 'Search help topics', ar: 'البحث في مواضيع المساعدة' })}
            </label>
            <div className="search-input-wrap">
              <Icon name="search" size={21} />
              <input
                id="help-search-input"
                type="search"
                dir="auto"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                autoComplete="off"
                placeholder={pick({
                  en: 'Orders, delivery, returns…',
                  ar: 'الطلبات، التوصيل، الإرجاع…',
                })}
                aria-controls="help-topics"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    document.getElementById('help-search-input')?.focus();
                  }}
                  aria-label={pick({ en: 'Clear help search', ar: 'مسح بحث المساعدة' })}
                >
                  <Icon name="close" size={20} />
                </button>
              )}
            </div>
          </div>
          <div
            className="help-featured-links"
            role="navigation"
            aria-label={pick({ en: 'Quick help', ar: 'مساعدة سريعة' })}
          >
            <Link to="/order-tracking" className="help-featured-link">
              <Icon name="orders" size={22} />
              <span>
                <strong>{pick({ en: 'Track an order', ar: 'تتبع طلب' })}</strong>
                <small>
                  {pick({
                    en: 'Look up your current order status',
                    ar: 'تحقّق من حالة طلبك',
                  })}
                </small>
              </span>
              <Icon name="next" size={18} />
            </Link>
            <Link to="/account?section=orders" className="help-featured-link">
              <Icon name="user" size={22} />
              <span>
                <strong>{pick({ en: 'My orders', ar: 'طلباتي' })}</strong>
                <small>
                  {pick({
                    en: 'View orders saved to your account',
                    ar: 'راجع الطلبات المحفوظة في حسابك',
                  })}
                </small>
              </span>
              <Icon name="next" size={18} />
            </Link>
            <Link to="/contact" className="help-featured-link">
              <Icon name="chat" size={22} />
              <span>
                <strong>{pick({ en: 'Contact support', ar: 'تواصل مع الدعم' })}</strong>
                <small>
                  {pick({
                    en: 'Questions about training or shopping',
                    ar: 'استفسارات التدريب والشراء',
                  })}
                </small>
              </span>
              <Icon name="next" size={18} />
            </Link>
          </div>
          <h2 className="help-topics-heading">
            {pick({ en: 'Help topics', ar: 'مواضيع المساعدة' })}
          </h2>
          {normalizedQuery && filtered.length > 0 && (
            <p className="help-result-count" role="status">
              {pick({
                en: filtered.length === 1 ? '1 topic' : `${filtered.length} topics`,
                ar:
                  filtered.length === 1
                    ? 'موضوع واحد'
                    : filtered.length === 2
                      ? 'موضوعان'
                      : `${filtered.length} مواضيع`,
              })}
            </p>
          )}
          <div className="help-accordions" id="help-topics">
            {filtered.map((topic) => {
              const panelId = `help-${topic.id}`;
              const expanded = open === topic.id;
              return (
                <section className="help-topic" key={topic.id}>
                  <h3>
                    <button
                      type="button"
                      aria-expanded={expanded}
                      aria-controls={panelId}
                      onClick={() => setOpen(expanded ? '' : topic.id)}
                    >
                      <span>{pick(topic.title)}</span>
                      <Icon name={expanded ? 'minus' : 'plus'} size={20} />
                    </button>
                  </h3>
                  <div id={panelId} hidden={!expanded}>
                    <p>{pick(topic.summary)}</p>
                    <div className="help-topic-links">
                      {topic.links.map((link) => (
                        <Link key={link.to} to={link.to}>
                          {pick(link.label)}
                        </Link>
                      ))}
                    </div>
                  </div>
                </section>
              );
            })}
            {!filtered.length && (
              <div className="notice notice--muted" role="status">
                <p>
                  {pick({
                    en: 'No help topics match your search.',
                    ar: 'لا توجد مواضيع مساعدة مطابقة لبحثك.',
                  })}
                </p>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    setQuery('');
                    document.getElementById('help-search-input')?.focus();
                  }}
                >
                  {pick({ en: 'Clear search', ar: 'مسح البحث' })}
                </button>
              </div>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
