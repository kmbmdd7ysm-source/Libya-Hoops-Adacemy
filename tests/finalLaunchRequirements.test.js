import { describe, it, expect } from 'vitest';
import { products } from '../src/data/products';
import { categories } from '../src/data/categories';
import { onlineTraining } from '../src/data/onlineTraining';
import { getSizeGuide } from '../src/data/sizeGuide';
describe('final launch', () => {
  it('new products', () => {
    for (const slug of ['own-the-game-essential-tee', 'own-the-game-sleeveless-top'])
      expect(products.find((x) => x.slug === slug)?.colors).toHaveLength(3);
  });
  it('compression order', () => {
    const x = categories[0].subcategories.map((x) => x.slug);
    expect(x.indexOf('compression')).toBe(x.indexOf('shorts') + 1);
  });
  it('xxl compression', () =>
    expect(getSizeGuide('compression').rows.some((x) => x[0] === 'XXL')).toBe(true));
  it('training', () =>
    expect(
      [
        'vert-code-elite',
        'overtime-athletes-performance',
        'bodyweight-work',
        'full-body-strength',
        'full-week-legs',
      ].every((slug) => onlineTraining.some((x) => x.slug === slug)),
    ).toBe(true));
});
