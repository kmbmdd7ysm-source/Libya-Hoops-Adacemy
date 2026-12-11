import { existsSync } from 'node:fs';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LanguageProvider } from '../src/context/LanguageContext';
import SmartImage from '../src/components/common/SmartImage';
import { products } from '../src/data/products';

describe('product media integrity', () => {
  it('never uses the same source for primary and hover media', () => {
    for (const product of products) {
      if (product.hoverImage) expect(product.hoverImage).not.toBe(product.image);
    }
  });

  it('keeps supplied media mapped to the matching garment type', () => {
    const tee = products.find((product) => product.id === 'p016');
    const longSleeve = products.find((product) => product.id === 'p017');
    expect(tee.name.en).toBe('LHA Hoopers Tee');
    expect(tee.image).toContain('hoopers-performance-tee-black');
    expect(tee.hoverImage).toBeNull();
    expect(longSleeve.productType).toBe('Long Sleeve Performance Top');
    expect(longSleeve.image).toContain('hoopers-long-sleeve-performance-grey');
  });

  it('resolves supplied photography for each published product or declares missing media', () => {
    for (const product of products) {
      if (product.image) expect(existsSync('public' + product.image)).toBe(true);
      else expect(product.mediaStatus).toBe('missing');
      for (const color of product.colors) {
        if (color.image) expect(existsSync('public' + color.image)).toBe(true);
      }
    }
  });
});

describe('SmartImage fallback', () => {
  it('tries the original photo after an optimized file fails, then provides an accessible fallback', () => {
    render(
      <LanguageProvider>
        <SmartImage src="/images/programs/camps.webp" alt="Camp" />
      </LanguageProvider>,
    );
    expect(screen.getByRole('img', { name: 'Camp' }).getAttribute('src')).toContain(
      '/camps.opt.webp',
    );
    fireEvent.error(screen.getByRole('img', { name: 'Camp' }));
    expect(screen.getByRole('img', { name: 'Camp' }).getAttribute('src')).toContain('/camps.webp');
    fireEvent.error(screen.getByRole('img', { name: 'Camp' }));
    expect(screen.getByRole('img', { name: 'Camp' })).toHaveTextContent('Image unavailable');
  });
  it('renders an accessible branded missing-media state rather than unrelated imagery', () => {
    render(
      <LanguageProvider>
        <SmartImage src={null} alt="Elite Hoodie" />
      </LanguageProvider>,
    );
    expect(screen.getByRole('img', { name: 'Elite Hoodie' })).toHaveTextContent(
      'Media coming soon',
    );
  });
});
