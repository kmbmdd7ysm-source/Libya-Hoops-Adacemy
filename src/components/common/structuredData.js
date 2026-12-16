import { SITE } from '../../config.js';

// Use the same public facts at build time and after navigation. Only the
// live product and training pages can append a current Offer.
export function productSchema(product, pick, image) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: pick(product.name),
    description: pick(product.description),
    sku: product.sku,
    url: SITE.domain + '/products/' + product.slug,
    image: new URL(image, SITE.domain).href,
    brand: { '@type': 'Brand', name: SITE.name },
  };
}

export function courseSchema(name, description) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Course',
    name,
    description,
    provider: { '@type': 'Organization', name: SITE.name, sameAs: SITE.domain },
  };
}

export function collectionSchema(name, path) {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name,
    url: SITE.domain + path,
  };
}

export function faqSchema(questions, pick) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: questions.map((item) => ({
      '@type': 'Question',
      name: pick(item.q),
      acceptedAnswer: { '@type': 'Answer', text: pick(item.a) },
    })),
  };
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
