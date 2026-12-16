import { SITE } from '../src/config.js';

export function addStaticSchema(html, schemas = []) {
  // An HTML parser recognizes a closing script tag even inside a JSON string.
  const data = schemas.map((schema) => {
    const json = JSON.stringify(schema).replaceAll('<', '\\u003c');
    return `<script type="application/ld+json" data-static-schema>${json}</script>`;
  });
  return html.replace('</head>', () => data.join('\n') + '</head>');
}

export function publicSitemap(sitemap, routes) {
  const known = new Map(
    [...sitemap.matchAll(/<url>\s*<loc>([^<]+)<\/loc>[\s\S]*?<\/url>/g)].map(([entry, url]) => [
      url,
      entry,
    ]),
  );
  const entries = routes
    .filter((route) => !route.noindex)
    .map((route) => {
      const url = SITE.domain + route.path;
      return '  ' + (known.get(url) || `<url><loc>${url}</loc></url>`);
    });
  return sitemap.replace(/(<urlset[^>]*>)[\s\S]*<\/urlset>/, (_, start) =>
    [start, ...entries, '</urlset>'].join('\n'),
  );
}
