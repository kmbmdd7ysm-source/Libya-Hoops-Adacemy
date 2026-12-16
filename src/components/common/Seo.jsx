import { useEffect } from 'react';
import { Helmet } from 'react-helmet-async';
import { SITE } from '../../config';
import { useLanguage } from '../../context/LanguageContext';

// Route-level SEO: title, description, canonical, Open Graph, Twitter, JSON-LD.
/**
 * @typedef {Record<string, unknown>} StructuredData
 * @param {{
 *   title: string,
 *   description?: string,
 *   path?: string,
 *   image?: string | null,
 *   type?: string,
 *   noindex?: boolean,
 *   jsonLd?: StructuredData | StructuredData[]
 * }} props
 */
export default function Seo({
  title,
  description,
  path = '/',
  image = SITE.defaultOg,
  type = 'website',
  noindex = ['/account', '/favorites', '/compare', '/orders'].includes(path),
  jsonLd = [],
}) {
  const { lang } = useLanguage();
  const summary = description || title;
  const alternate = lang === 'ar' ? 'en' : 'ar';
  const canonical = `${SITE.domain}${path === '/' ? '' : path}`;
  const artwork = image || SITE.defaultOg;
  const absoluteImage = artwork.startsWith('http') ? artwork : `${SITE.domain}${artwork}`;
  const fullTitle =
    title?.includes(SITE.name) || title?.includes('ليبيا هوبس') ? title : `${title} | ${SITE.name}`;
  // Publish only committed metadata. Interrupted renders must not leave a stale
  // quote, and hydration must see the same page tree that was prerendered.
  useEffect(() => {
    document.head.querySelectorAll('script[data-static-schema]').forEach((tag) => tag.remove());
    const tags = (Array.isArray(jsonLd) ? jsonLd : [jsonLd]).filter(Boolean).map((schema) => {
      const tag = document.createElement('script');
      tag.type = 'application/ld+json';
      tag.textContent = JSON.stringify(schema);
      return tag;
    });
    if (tags.length) document.head.append(...tags);
    return () => tags.forEach((tag) => tag.remove());
  }, [jsonLd]);
  return (
    <Helmet htmlAttributes={{ lang, dir: lang === 'ar' ? 'rtl' : 'ltr' }}>
      <title>{fullTitle}</title>
      <meta name="description" content={summary} />
      <meta
        name="robots"
        content={noindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large'}
      />
      <link rel="canonical" href={canonical} />
      <meta property="og:site_name" content={SITE.name} />
      <meta property="og:type" content={type} />
      <meta property="og:url" content={canonical} />
      <meta property="og:title" content={fullTitle} />
      <meta property="og:description" content={summary} />
      <meta property="og:image" content={absoluteImage} />
      {artwork === SITE.defaultOg && <meta property="og:image:width" content="1200" />}
      {artwork === SITE.defaultOg && <meta property="og:image:height" content="630" />}
      {artwork === SITE.defaultOg && <meta property="og:image:type" content="image/png" />}
      <meta property="og:locale" content={SITE.locale[lang].replace('-', '_')} />
      <meta property="og:locale:alternate" content={SITE.locale[alternate].replace('-', '_')} />
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={fullTitle} />
      <meta name="twitter:description" content={summary} />
      <meta name="twitter:image" content={absoluteImage} />
    </Helmet>
  );
}

export { organizationSchema } from './structuredData';
