import { Injectable } from '@nestjs/common';
import type { Product } from '@shopstream/contracts';
import { DiscoveryRepository } from '../discovery.repository';
import type { RelatedCandidate, RelatedItemsContext, RelatedItemsProvider } from '../related-items.provider';
import { roundScore } from './vector-similar.provider';

/** Reads precomputed complements. Empty until the generator in step 12 fills product_relations. */
@Injectable()
export class LlmComplementProvider implements RelatedItemsProvider {
  readonly name = 'llm-complement';
  readonly supports = ['COMPLEMENT'] as const;

  constructor(private readonly discovery: DiscoveryRepository) {}

  async find(_ctx: RelatedItemsContext, source: Product): Promise<RelatedCandidate[]> {
    const rows = await this.discovery.llmComplements(source.id);
    return rows
      .filter((row) => row.productId !== source.id)
      .map((row) => ({
        productId: row.productId,
        score: roundScore(row.score),
        reason: row.reason,
        source: 'LLM' as const,
      }));
  }
}
