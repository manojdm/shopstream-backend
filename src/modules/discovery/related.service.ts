import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import type { Product, RelatedItem, RelatedQuery, RelatedResponse } from '@shopstream/contracts';
import { LRUCache } from 'lru-cache';
import { NotFoundError } from '../../common/errors/domain-error';
import { CatalogReader } from '../catalog/catalog.reader';
import { PRODUCT_CHANGED } from '../catalog/events/product-changed.event';
import { CompositeRelatedItemsProvider } from './providers/composite.provider';
import type { RelatedCandidate } from './related-items.provider';

@Injectable()
export class RelatedService {
  private readonly cache = new LRUCache<string, RelatedResponse>({ max: 500, ttl: 300_000 });

  constructor(
    private readonly catalog: CatalogReader,
    private readonly composite: CompositeRelatedItemsProvider,
  ) {}

  @OnEvent(PRODUCT_CHANGED)
  clearCache(): void {
    this.cache.clear();
  }

  async forProduct(id: string, query: RelatedQuery): Promise<RelatedResponse> {
    const key = `${id}:${query.type ?? 'both'}:${query.limit}`;
    const cached = this.cache.get(key);
    if (cached) return cached;

    const source = await this.catalog.getById(id);
    if (!source || source.status === 'ARCHIVED') {
      throw new NotFoundError('PRODUCT_NOT_FOUND', `No product with id ${id}.`);
    }

    const response: RelatedResponse = { productId: source.id };
    if (!query.type || query.type === 'SIMILAR') {
      response.similar = await this.list(source, 'SIMILAR', query.limit);
    }
    if (!query.type || query.type === 'COMPLEMENT') {
      response.complement = await this.list(source, 'COMPLEMENT', query.limit);
    }
    this.cache.set(key, response);
    return response;
  }

  private async list(source: Product, type: 'SIMILAR' | 'COMPLEMENT', limit: number): Promise<RelatedItem[]> {
    const candidates = await this.composite.find({ productId: source.id, type, limit }, source);
    return this.hydrate(candidates.filter((candidate) => candidate.productId !== source.id));
  }

  private async hydrate(candidates: RelatedCandidate[]): Promise<RelatedItem[]> {
    const products = await this.catalog.getByIds(candidates.map((candidate) => candidate.productId));
    const byId = new Map(products.map((product) => [product.id, product]));
    return candidates.flatMap((candidate) => {
      const product = byId.get(candidate.productId);
      if (!product || product.status === 'ARCHIVED') return [];
      return [
        {
          productId: product.id,
          name: product.name,
          price: product.price,
          currency: product.currency.trim(),
          imageUrl: product.imageUrl,
          category: product.category,
          stockLevel: product.stockLevel,
          shortDescription: product.shortDescription,
          reason: candidate.reason,
          source: candidate.source,
          score: candidate.score,
        },
      ];
    });
  }
}
