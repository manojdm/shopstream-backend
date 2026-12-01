import type { Product } from '@shopstream/contracts';
import {
  distinctReasons,
  keepLlmComplement,
  mergeCandidates,
  padRelated,
  selectDiverse,
} from './composite.provider';

const source = product('PRD-001', ['audio']);

describe('compose related items', () => {
  it('keeps the higher score and the higher-priority reason', () => {
    const merged = mergeCandidates([
      [{ productId: 'PRD-007', score: 0.4, reason: 'vector', source: 'VECTOR' }],
      [{ productId: 'PRD-007', score: 0.9, reason: 'Keeps your earbuds charged', source: 'RULE' }],
      [{ productId: 'PRD-007', score: 0.2, reason: 'Often bought together', source: 'CO_PURCHASE' }],
    ]);
    expect(merged).toEqual([
      { productId: 'PRD-007', score: 0.9, reason: 'Often bought together', source: 'CO_PURCHASE' },
    ]);
  });

  it('caps a tag cluster at two items and drops the source product is handled by callers', () => {
    const items = ['PRD-025', 'PRD-026', 'PRD-027', 'PRD-029'].map((id, index) => ({
      productId: id,
      score: 1 - index * 0.1,
      reason: id,
      source: 'RULE' as const,
      product: product(id, ['coffee', id]),
    }));
    const chosen = selectDiverse(items, source, 6);
    expect(chosen.map((item) => item.productId)).toEqual(['PRD-025', 'PRD-026', 'PRD-027', 'PRD-029']);
  });

  it('keeps at most two items from one tag cluster, then pads with the category fallback', () => {
    const crowded = [0, 1, 2].map((index) => ({
      productId: `PRD-10${index}`,
      score: 1 - index * 0.1,
      reason: 'same',
      source: 'VECTOR' as const,
      product: product(`PRD-10${index}`, ['audio', 'wireless']),
    }));
    const fallback = {
      productId: 'PRD-015',
      score: 0.2,
      reason: 'Same category',
      source: 'CATEGORY' as const,
      product: product('PRD-015', ['power', 'cable']),
    };
    const diverse = selectDiverse(crowded, source, 6);
    expect(diverse).toHaveLength(2);
    const padded = padRelated(diverse, [...crowded, fallback], 6);
    expect(padded.map((item) => item.productId)).toEqual(['PRD-100', 'PRD-101', 'PRD-015']);
  });

  it('drops a cross-category LLM complement with no shared tag and no rule', () => {
    const rain = { category: 'APPAREL', tags: ['commute', 'rain', 'cycling'] };
    const lamp = { category: 'HOME', tags: ['desk', 'lighting', 'office'] };
    expect(keepLlmComplement(rain, lamp, 0.62, false)).toBe(false);
    expect(keepLlmComplement(rain, lamp, 0.2, true)).toBe(false);
    expect(keepLlmComplement(rain, { category: 'APPAREL', tags: ['running'] }, 0.5, false)).toBe(true);
    expect(keepLlmComplement(rain, lamp, 0.5, true)).toBe(true);
  });

  it('gives each item its own reason when a phrase reason was copied', () => {
    const reasons = distinctReasons([
      {
        productId: 'PRD-018',
        reason: 'Increase visibility and safety in low-light conditions',
        shortDescription: 'Be seen on dark runs',
      },
      {
        productId: 'PRD-006',
        reason: 'Increase visibility and safety in low-light conditions',
        shortDescription: 'Focused light for desk work',
      },
    ]);
    expect(reasons.get('PRD-018')).toBe('Be seen on dark runs');
    expect(reasons.get('PRD-006')).toBe('Focused light for desk work');
    expect(new Set(reasons.values()).size).toBe(2);
  });
});

function product(id: string, tags: string[]): Product {
  return {
    id,
    sku: id,
    name: id,
    shortDescription: '',
    description: '',
    category: 'ELECTRONICS',
    price: 10,
    priceCents: 1000,
    currency: 'USD',
    stockLevel: 4,
    status: 'ACTIVE',
    imageUrl: null,
    tags,
    attributes: {},
    createdAt: '',
    updatedAt: '',
  };
}
