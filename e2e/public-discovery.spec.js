import { expect, test } from '@playwright/test';

test('public discovery serves a JSON catalog and links only the public sitemap', async ({
  request,
}) => {
  const response = await request.get('/.well-known/ard.json');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toMatch(/^application\/json\b/i);
  const { entries } = await response.json();
  expect(entries).toHaveLength(1);
  const [entry] = entries;
  expect(entry.identifier).toBe('urn:air:www.libyahoopsacademy.com:sitemap');
  expect(entry.url).toBe('https://www.libyahoopsacademy.com/sitemap.xml');
  expect(entry.type).toBe('application/xml');
  expect(entry.representativeQueries.length).toBeGreaterThanOrEqual(2);

  const sitemap = await request.get(new URL(entry.url).pathname);
  expect(sitemap.status()).toBe(200);
  expect(await sitemap.text()).toContain(
    '<loc>https://www.libyahoopsacademy.com/online-training</loc>',
  );
});
