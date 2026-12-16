import { SITE } from '../config.js';

/**
 * @param {string} home Localized name of the home page.
 * @param {ReadonlyArray<{ label: string, to?: string }>} crumbs Visible catalog trail.
 */
export function breadcrumbSchema(home, crumbs) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: home, item: SITE.domain },
      ...crumbs.map(({ label, to }, index) => ({
        '@type': 'ListItem',
        position: index + 2,
        name: label,
        // The last item describes the current page, even on the linked shop root.
        ...(index < crumbs.length - 1 && to ? { item: SITE.domain + to } : {}),
      })),
    ],
  };
}
