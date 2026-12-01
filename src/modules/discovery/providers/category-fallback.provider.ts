import { Injectable } from '@nestjs/common';
import type { Product } from '@shopstream/contracts';
import { CatalogReader } from '../../catalog/catalog.reader';
import { similarReason } from '../reason.builder';
import type { RelatedCandidate, RelatedItemsContext, RelatedItemsProvider } from '../related-items.provider';
import { roundScore } from './vector-similar.provider';

@Injectable()
export class CategoryFallbackProvider implements RelatedItemsProvider {
  readonly name = 'category-fallback';
  readonly supports = ['SIMILAR'] as const;

  constructor(private readonly catalog: CatalogReader) {}

  async find(_ctx: RelatedItemsContext, source: Product): Promise<RelatedCandidate[]> {
    const page = await this.catalog.list({ category: source.category, page: 1, pageSize: 50, sort: 'name' });
    return page.items
      .filter((item) => item.id !== source.id && item.status !== 'ARCHIVED')
      .map((item) => {
        const overlap = jaccard(source.tags, item.tags);
        const proximity = priceProximity(source.price, item.price);
        return {
          productId: item.id,
          score: roundScore(Math.max(0.05, 0.7 * overlap + 0.3 * proximity)),
          reason: similarReason(source, item),
          source: 'CATEGORY' as const,
        };
      })
      .sort((left, right) => right.score - left.score || left.productId.localeCompare(right.productId));
  }
}

function jaccard(leftTags: string[], rightTags: string[]): number {
  const left = new Set(leftTags);
  const right = new Set(rightTags);
  let shared = 0;
  for (const tag of left) if (right.has(tag)) shared += 1;
  const union = left.size + right.size - shared;
  return union === 0 ? 0 : shared / union;
}

function priceProximity(left: number, right: number): number {
  const scale = Math.max(left, right, 1);
  return 1 - Math.min(1, Math.abs(left - right) / scale);
}
