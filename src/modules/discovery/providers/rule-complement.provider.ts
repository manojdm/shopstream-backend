import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Product } from '@shopstream/contracts';
import { CatalogReader } from '../../catalog/catalog.reader';
import { VECTOR_INDEX, type VectorIndex } from '../../embeddings/vector-index.port';
import { DiscoveryRepository, type ComplementRuleRow } from '../discovery.repository';
import { ruleReason } from '../reason.builder';
import type { RelatedCandidate, RelatedItemsContext, RelatedItemsProvider } from '../related-items.provider';
import { roundScore } from './vector-similar.provider';

const SUBSTITUTE_SIMILARITY = 0.8;

@Injectable()
export class RuleComplementProvider implements RelatedItemsProvider {
  readonly name = 'rule-complement';
  readonly supports = ['COMPLEMENT'] as const;
  private readonly logger = new Logger(RuleComplementProvider.name);

  constructor(
    private readonly discovery: DiscoveryRepository,
    private readonly catalog: CatalogReader,
    @Inject(VECTOR_INDEX) private readonly vectors: VectorIndex,
  ) {}

  async find(_ctx: RelatedItemsContext, source: Product): Promise<RelatedCandidate[]> {
    const [rules, page, similarity] = await Promise.all([
      this.discovery.rules(),
      this.catalog.list({ page: 1, pageSize: 50, sort: 'name' }),
      this.similarityTo(source.id),
    ]);
    const matching = rules.filter((rule) => ruleMatches(rule, source));
    const best = new Map<string, RelatedCandidate>();
    for (const rule of matching) {
      for (const item of page.items) {
        if (item.id === source.id || item.status === 'ARCHIVED' || !item.tags.includes(rule.targetTag))
          continue;
        if (rule.targetCategory && item.category !== rule.targetCategory) continue;
        const sim = similarity.get(item.id) ?? 0;
        if (item.category === source.category && sim > SUBSTITUTE_SIMILARITY) continue;
        const penalty = item.category === source.category ? 1 - 0.5 * sim : 1;
        const score = roundScore(rule.weight * penalty);
        const current = best.get(item.id);
        if (current && current.score >= score) continue;
        best.set(item.id, {
          productId: item.id,
          score,
          reason: ruleReason(rule.reasonTemplate, source.name),
          source: 'RULE',
        });
      }
    }
    return [...best.values()];
  }

  private async similarityTo(productId: string): Promise<Map<string, number>> {
    try {
      const hits = await this.vectors.knnByProduct(productId, { k: 36, excludeIds: [productId] });
      return new Map(hits.map((hit) => [hit.productId, Math.max(0, Math.min(1, 1 - hit.distance))]));
    } catch (error) {
      this.logger.warn({ err: error, productId }, 'complement similarity lookup failed');
      return new Map();
    }
  }
}

function ruleMatches(rule: ComplementRuleRow, source: Product): boolean {
  if (rule.sourceCategory && rule.sourceCategory !== source.category) return false;
  if (rule.sourceTag && !source.tags.includes(rule.sourceTag)) return false;
  return rule.sourceCategory !== null || rule.sourceTag !== null;
}
