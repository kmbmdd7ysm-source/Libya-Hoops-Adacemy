import { expect, it } from 'vitest';
import { addStaticSchema, publicSitemap } from '../scripts/static-metadata.mjs';
import { SITE } from '../src/config';
import { productSchema } from '../src/components/common/structuredData';
import { products } from '../src/data/products';

it('embeds catalog copy as inert, parseable JSON without publishing fallback prices', () => {
  const pages = products.map((p) => productSchema(p, (value) => value.en, p.image));
  const fixture = { ...pages[0], description: 'A </script><p>sample</p> $& & < > بطاقات' };
  const html = addStaticSchema('<html><head></head><body></body></html>', [...pages, fixture]);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  expect(doc.body.childNodes).toHaveLength(0);
  const records = [
    ...doc.head.querySelectorAll('script[type="application/ld+json"][data-static-schema]'),
  ].map((node) => JSON.parse(node.textContent));
  expect(records).toEqual([...pages, fixture]);
  for (const record of records) {
    expect(record).not.toHaveProperty('offers');
    expect(record.image).toMatch(/^https:\/\//);
  }
});

it('rebuilds the public sitemap without carrying stale, duplicate or private URLs forward', () => {
  const entry = (path) =>
    '<url><loc>' + SITE.domain + path + '</loc><priority>0.8</priority></url>';
  const seed =
    '<urlset>' +
    ['/shop', '/account', '/products/retired', '/shop'].map(entry).join('') +
    '</urlset>';
  const routes = [{ path: '/shop' }, { path: '/account', noindex: true }, { path: '/help' }];
  const generated = publicSitemap(seed, routes);
  const parsed = new DOMParser().parseFromString(generated, 'application/xml');
  expect([...parsed.querySelectorAll('loc')].map((n) => n.textContent)).toEqual([
    SITE.domain + '/shop',
    SITE.domain + '/help',
  ]);
  expect(parsed.querySelector('priority').textContent).toBe('0.8');
  expect(publicSitemap(generated, routes)).toBe(generated);
});
