import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Product } from '@shopstream/contracts';
import { VECTOR_INDEX, type VectorIndex } from '../../embeddings/vector-index.port';
import { CatalogReader } from '../../catalog/catalog.reader';
import { similarReason } from '../reason.builder';
import type { RelatedCandidate, RelatedItemsContext, RelatedItemsProvider } from '../related-items.provider';

@Injectable()
export class VectorSimilarProvider implements RelatedItemsProvider {
  readonly name = 'vector-similar';
  readonly supports = ['SIMILAR'] as const;
  private readonly logger = new Logger(VectorSimilarProvider.name);

  constructor(
    @Inject(VECTOR_INDEX) private readonly vectors: VectorIndex,
    private readonly catalog: CatalogReader,
  ) {}

  async find(ctx: RelatedItemsContext, source: Product): Promise<RelatedCandidate[]> {
    let hits;
    try {
      hits = await this.vectors.knnByProduct(source.id, { k: 12, excludeIds: [source.id] });
    } catch (error) {
      this.logger.warn({ err: error, productId: source.id }, 'similar vector lookup failed');
      return [];
    }
    const products = await this.catalog.getByIds(hits.map((hit) => hit.productId));
    const byId = new Map(products.map((product) => [product.id, product]));
    const candidates: RelatedCandidate[] = [];
    for (const hit of hits) {
      const product = byId.get(hit.productId);
      if (!product || product.status === 'ARCHIVED' || product.id === source.id) continue;
      const similarity = Math.max(0, Math.min(1, 1 - hit.distance));
      const sameCategory = product.category === source.category ? 1 : 0.85;
      candidates.push({
        productId: product.id,
        score: roundScore(similarity * sameCategory),
        reason: similarReason(source, product),
        source: 'VECTOR',
      });
    }
    return candidates;
  }
}

export function roundScore(score: number): number {
  return Math.round(score * 10_000) / 10_000;
}
