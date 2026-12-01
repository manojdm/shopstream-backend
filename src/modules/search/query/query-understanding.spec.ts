import { acceptUnderstanding } from './query-understanding';

const tags = new Set(['coffee', 'gift', 'audio']);

describe('acceptUnderstanding', () => {
  it('keeps an explicit price and drops tags that are not in the catalog', () => {
    const accepted = acceptUnderstanding(
      'gift under $30 for a coffee lover',
      {
        rewrittenQuery: 'coffee gift',
        hardFilters: { minPrice: null, maxPrice: 30, category: null },
        softBoosts: { categories: ['HOME'], tags: ['coffee', 'gift', 'spaceship'] },
        isNavigational: false,
      },
      tags,
    );
    expect(accepted.filters.maxPrice).toBe(30);
    expect(accepted.boosts.tags).toEqual(['coffee', 'gift']);
    expect(accepted.rewrittenQuery).toBe('coffee gift');
  });

  it('drops a price the shopper did not state', () => {
    const accepted = acceptUnderstanding(
      'wireless listening for commuting',
      {
        rewrittenQuery: 'wireless earbuds for commuting',
        hardFilters: { minPrice: null, maxPrice: 30, category: null },
        softBoosts: { categories: [], tags: [] },
        isNavigational: false,
      },
      tags,
    );
    expect(accepted.filters.maxPrice).toBeNull();
  });

  it('does not rewrite a navigational query', () => {
    const accepted = acceptUnderstanding(
      'SKU-ELEC-002',
      {
        rewrittenQuery: 'usb hub',
        hardFilters: { minPrice: null, maxPrice: null, category: null },
        softBoosts: { categories: [], tags: [] },
        isNavigational: true,
      },
      tags,
    );
    expect(accepted.rewrittenQuery).toBeNull();
  });
});
