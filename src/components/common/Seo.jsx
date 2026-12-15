import { createPortal } from 'react-dom';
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
  const canonical = `${SITE.domain}${path === '/' ? '' : path}`;
  const artwork = image || SITE.defaultOg;
  const absoluteImage = artwork.startsWith('http') ? artwork : `${SITE.domain}${artwork}`;
  const fullTitle =
    title?.includes(SITE.name) || title?.includes('ليبيا هوبس') ? title : `${title} | ${SITE.name}`;
  const schemas = (Array.isArray(jsonLd) ? jsonLd : [jsonLd]).filter(Boolean);
  // Tie JSON-LD to the committed page. An interrupted Helmet render can otherwise
  // leave an obsolete offer alongside its replacement after a quote arrives.
  return (
    <>
      <Helmet htmlAttributes={{ lang, dir: lang === 'ar' ? 'rtl' : 'ltr' }}>
        <title>{fullTitle}</title>
        <meta name="description" content={description} />
        <meta
          name="robots"
          content={noindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large'}
        />
        <link rel="canonical" href={canonical} />
        <meta property="og:site_name" content={SITE.name} />
        <meta property="og:type" content={type} />
        <meta property="og:url" content={canonical} />
        <meta property="og:title" content={fullTitle} />
        <meta property="og:description" content={description} />
        <meta property="og:image" content={absoluteImage} />
        {artwork === SITE.defaultOg && <meta property="og:image:width" content="1200" />}
        {artwork === SITE.defaultOg && <meta property="og:image:height" content="630" />}
        {artwork === SITE.defaultOg && <meta property="og:image:type" content="image/png" />}
        <meta property="og:locale" content={lang === 'ar' ? 'ar_AR' : 'en_US'} />
        <meta property="og:locale:alternate" content={lang === 'ar' ? 'en_US' : 'ar_AR'} />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={fullTitle} />
        <meta name="twitter:description" content={description} />
        <meta name="twitter:image" content={absoluteImage} />
      </Helmet>
      {typeof document !== 'undefined' &&
        schemas.length > 0 &&
        createPortal(
          schemas.map((schema, i) => (
            <script key={i} type="application/ld+json">
              {JSON.stringify(schema)}
            </script>
          )),
          document.head,
        )}
    </>
  );
}

// Site-wide Organization + WebSite schema (used on the homepage).
export function organizationSchema() {
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'SportsOrganization',
      name: SITE.name,
      alternateName: SITE.shortName,
      url: SITE.domain,
      logo: `${SITE.domain}${SITE.logo}`,
      sport: 'Basketball',
      ...(SITE.email ? { email: SITE.email } : {}),
      ...(Object.values(SITE.social).some(Boolean)
        ? { sameAs: Object.values(SITE.social).filter(Boolean) }
        : {}),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: SITE.name,
      url: SITE.domain,
      potentialAction: {
        '@type': 'SearchAction',
        target: `${SITE.domain}/search?q={query}`,
        'query-input': 'required name=query',
      },
    },
  ];
}
