import { expect, it } from 'vitest';
import { publicShareUrl } from '../src/utils/sharing';

it('shares the public route and catalog options without forwarding query or fragment data', () => {
  const origin = 'https://store.example';
  const location = new URL(
    '/shop/product?email=fixture%40example.test&size=unlisted#private',
    origin,
  );
  expect(publicShareUrl(origin, location, { color: 'navy', size: 'XL' })).toBe(
    'https://store.example/shop/product?color=navy&size=XL',
  );
  expect(publicShareUrl(origin, location)).toBe('https://store.example/shop/product');
});
