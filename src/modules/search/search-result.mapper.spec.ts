import type { Product } from '@shopstream/contracts';
import { matchedTerms } from './search-result.mapper';

describe('matchedTerms', () => {
  const shorts = product('Running shorts for someone who trains', ['running', 'gift']);

  it('drops stopwords and returns the stemmed lexeme that matched', () => {
    expect(matchedTerms('for who runs', shorts)).toEqual(['run']);
    expect(matchedTerms('gifts for runners', shorts)).toEqual(['gift']);
  });

  it('de-duplicates and keeps at most three', () => {
    expect(matchedTerms('running run runs gift gifts athletic', shorts)).toEqual(['run', 'gift']);
  });
});

function product(description: string, tags: string[]): Product {
  return {
    id: 'PRD-004',
    sku: 'SKU',
    name: 'Running Shorts — Navy',
    shortDescription: 'Lightweight training shorts',
    description,
    category: 'APPAREL',
    price: 39.99,
    priceCents: 3999,
    currency: 'USD',
    stockLevel: 10,
    status: 'ACTIVE',
    imageUrl: null,
    tags,
    attributes: {},
    createdAt: '',
    updatedAt: '',
  };
}
