import { describe, expect, it } from 'vitest';
import {
  confirmedQuantity,
  summarizeConfirmedInventory,
  toConfirmedInventory,
} from '../src/utils/confirmedInventory';

const variants = [
  { sku: 'shirt-L', stock: 1 },
  { sku: 'shirt-XL', stock: 2 },
];

describe('confirmed inventory claims', () => {
  it('never treats generated catalog stock, no authority, or a missing row as confirmed', () => {
    expect(confirmedQuantity(variants[1], null)).toBeNull();
    expect(toConfirmedInventory({ authority: 'not-enabled', variants: [] })).toBeNull();
    expect(toConfirmedInventory({ authority: 'center-vision', variants: {} })).toBeNull();
    const inventory = toConfirmedInventory({ authority: 'center-vision', variants: [] });
    expect(summarizeConfirmedInventory(variants, inventory)).toEqual({
      total: null,
      availability: null,
    });
  });

  it('distinguishes partial zero, all zero, and a known positive SKU', () => {
    expect(summarizeConfirmedInventory(variants, { 'shirt-L': 0 })).toEqual({
      total: null,
      availability: null,
    });
    expect(summarizeConfirmedInventory(variants, { 'shirt-L': 0, 'shirt-XL': 0 })).toEqual({
      total: 0,
      availability: 'OutOfStock',
    });
    expect(summarizeConfirmedInventory(variants, { 'shirt-XL': 2 })).toEqual({
      total: null,
      availability: 'InStock',
    });
  });

  it('rejects duplicate, negative, fractional, and nonnumeric quantities instead of turning them into stock', () => {
    const inventory = toConfirmedInventory({
      authority: 'center-vision',
      variants: [
        { sku: 'shirt-L', available: 1.25 },
        { sku: 'shirt-XL', available: 2 },
        { sku: 'shirt-XL', available: 2 },
        { sku: 'shirt-XXL', available: -1 },
        { sku: 'shirt-M', available: '0' },
        null,
        { sku: 'shirt-S', available: 0 },
      ],
    });
    expect(inventory).toEqual({
      'shirt-L': null,
      'shirt-XL': null,
      'shirt-XXL': null,
      'shirt-M': null,
      'shirt-S': 0,
    });
  });
});
