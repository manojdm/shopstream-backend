import type { Product } from '@shopstream/contracts';
import { applyBoost } from './business-boosts';

const product = {
  id: 'PRD-001',
  sku: 'SKU',
  name: 'Earbuds',
  shortDescription: 'commute',
  category: 'ELECTRONICS',
  price: 10,
  priceCents: 1000,
  currency: 'USD',
  stockLevel: 4,
  status: 'ACTIVE',
  imageUrl: null,
  tags: ['audio', 'gift'],
  description: '',
  attributes: {},
  createdAt: '',
  updatedAt: '',
} satisfies Product;

describe('applyBoost', () => {
  it('penalises an out-of-stock item and rewards a matching category and tag', () => {
    const inStock = applyBoost(1, product, { categories: ['ELECTRONICS'], tags: ['gift'] });
    expect(inStock.labels).toEqual(['in-stock', 'category:ELECTRONICS', 'tag']);
    expect(inStock.score).toBeCloseTo(1.1 * 1.05);

    const gone = applyBoost(
      1,
      { ...product, stockLevel: 0, status: 'OUT_OF_STOCK' },
      { categories: [], tags: [] },
    );
    expect(gone.score).toBeCloseTo(0.8);
    expect(gone.labels).toEqual(['out-of-stock']);
  });
});
