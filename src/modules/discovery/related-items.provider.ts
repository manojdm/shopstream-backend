import type { Product, RelatedSource, RelatedType } from '@shopstream/contracts';

export interface RelatedItemsContext {
  productId: string;
  type: RelatedType;
  limit: number;
  sessionId?: string;
  recentlyViewed?: string[];
}

export interface RelatedCandidate {
  productId: string;
  score: number;
  reason: string;
  source: RelatedSource;
}

export interface RelatedItemsProvider {
  readonly name: string;
  readonly supports: readonly RelatedType[];
  find(ctx: RelatedItemsContext, source: Product): Promise<RelatedCandidate[]>;
}

export const RELATED_ITEMS_PROVIDERS = Symbol('RELATED_ITEMS_PROVIDERS');

export const SOURCE_PRIORITY: RelatedSource[] = ['LLM', 'CO_PURCHASE', 'RULE', 'VECTOR', 'CATEGORY'];
