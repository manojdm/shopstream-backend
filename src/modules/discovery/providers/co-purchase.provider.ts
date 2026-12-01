import { Inject, Injectable } from '@nestjs/common';
import type { Product } from '@shopstream/contracts';
import { ORDER_INSIGHTS, type OrderInsights } from '../../orders/order-insights.port';
import type { RelatedCandidate, RelatedItemsContext, RelatedItemsProvider } from '../related-items.provider';
import { roundScore } from './vector-similar.provider';

@Injectable()
export class CoPurchaseProvider implements RelatedItemsProvider {
  readonly name = 'co-purchase';
  readonly supports = ['COMPLEMENT'] as const;

  constructor(@Inject(ORDER_INSIGHTS) private readonly insights: OrderInsights) {}

  async find(_ctx: RelatedItemsContext, source: Product): Promise<RelatedCandidate[]> {
    const rows = await this.insights.coPurchase(source.id);
    return rows
      .filter((row) => row.productId !== source.id)
      .map((row) => ({
        productId: row.productId,
        score: roundScore(Math.min(1, row.count / 5)),
        reason: 'Often bought together',
        source: 'CO_PURCHASE' as const,
      }));
  }
}
