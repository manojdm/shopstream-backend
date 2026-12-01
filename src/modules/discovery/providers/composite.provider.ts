import { Inject, Injectable } from '@nestjs/common';
import type { Product, RelatedSource } from '@shopstream/contracts';
import { CatalogReader } from '../../catalog/catalog.reader';
import {
  RELATED_ITEMS_PROVIDERS,
  SOURCE_PRIORITY,
  type RelatedCandidate,
  type RelatedItemsContext,
  type RelatedItemsProvider,
} from '../related-items.provider';

const OUT_OF_STOCK_FACTOR = 0.7;
const MAX_PER_CLUSTER = 2;
const COMPLEMENT_SCORE_FLOOR = 0.35;

interface Scored extends RelatedCandidate {
  product: Product;
}

@Injectable()
export class CompositeRelatedItemsProvider {
  constructor(
    @Inject(RELATED_ITEMS_PROVIDERS) private readonly providers: RelatedItemsProvider[],
    private readonly catalog: CatalogReader,
  ) {}

  async find(ctx: RelatedItemsContext, source: Product): Promise<RelatedCandidate[]> {
    const active = this.providers.filter((provider) => provider.supports.includes(ctx.type));
    const lists = await Promise.all(active.map((provider) => provider.find(ctx, source)));
    const merged = mergeCandidates(lists);
    const ruleBacked = new Set(
      lists
        .flat()
        .filter((candidate) => candidate.source === 'RULE')
        .map((candidate) => candidate.productId),
    );
    const products = await this.catalog.getByIds(merged.map((candidate) => candidate.productId));
    const byId = new Map(products.map((product) => [product.id, product]));
    const scored: Scored[] = [];
    for (const candidate of merged) {
      const product = byId.get(candidate.productId);
      if (!product || product.id === source.id || product.status === 'ARCHIVED') continue;
      if (
        ctx.type === 'COMPLEMENT' &&
        candidate.source === 'LLM' &&
        !keepLlmComplement(source, product, candidate.score, ruleBacked.has(product.id))
      ) {
        continue;
      }
      const factor = product.status === 'OUT_OF_STOCK' || product.stockLevel === 0 ? OUT_OF_STOCK_FACTOR : 1;
      scored.push({ ...candidate, score: Math.round(candidate.score * factor * 10_000) / 10_000, product });
    }
    scored.sort((left, right) => right.score - left.score || left.productId.localeCompare(right.productId));
    const chosen = padRelated(selectDiverse(scored, source, ctx.limit), scored, ctx.limit);
    const reasons = distinctReasons(
      chosen.map((item) => ({
        productId: item.productId,
        reason: item.reason,
        shortDescription: item.product.shortDescription,
      })),
    );
    return chosen.map((item) => ({
      productId: item.productId,
      score: item.score,
      reason: reasons.get(item.productId) ?? item.reason,
      source: item.source,
    }));
  }
}

/** Cross-category LLM complements need a shared use-context tag or a matching rule, and a score of at least 0.35 after the substitute penalty. */
export function keepLlmComplement(
  source: { category: string; tags: string[] },
  product: { category: string; tags: string[] },
  score: number,
  backedByRule: boolean,
): boolean {
  if (score < COMPLEMENT_SCORE_FLOOR) return false;
  if (product.category === source.category) return true;
  const shared = product.tags.some((tag) => source.tags.includes(tag));
  return shared || backedByRule;
}

/** A phrase reason copied onto two products is replaced with that product's own description. */
export function distinctReasons(
  items: Array<{ productId: string; reason: string; shortDescription: string }>,
): Map<string, string> {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item.reason, (counts.get(item.reason) ?? 0) + 1);
  const reasons = new Map<string, string>();
  for (const item of items) {
    const copied = (counts.get(item.reason) ?? 0) > 1;
    const own = item.shortDescription.trim();
    reasons.set(item.productId, copied && own.length > 0 ? own : item.reason);
  }
  return reasons;
}

export function mergeCandidates(lists: RelatedCandidate[][]): RelatedCandidate[] {
  const byId = new Map<string, RelatedCandidate>();
  for (const candidate of lists.flat()) {
    const current = byId.get(candidate.productId);
    if (!current) {
      byId.set(candidate.productId, candidate);
      continue;
    }
    const score = Math.max(current.score, candidate.score);
    const preferred = priority(candidate.source) < priority(current.source) ? candidate : current;
    byId.set(candidate.productId, { ...preferred, score });
  }
  return [...byId.values()];
}

export function selectDiverse(items: Scored[], source: Product, limit: number): Scored[] {
  const chosen: Scored[] = [];
  const counts = new Map<string, number>();
  for (const item of items) {
    const key = clusterKey(item.product, source);
    const used = counts.get(key) ?? 0;
    if (used >= MAX_PER_CLUSTER) continue;
    counts.set(key, used + 1);
    chosen.push(item);
    if (chosen.length === limit) return chosen;
  }
  return chosen;
}

export function padRelated(chosen: Scored[], ranked: Scored[], limit: number): Scored[] {
  const picked = new Set(chosen.map((item) => item.productId));
  const padded = [...chosen];
  for (const item of ranked) {
    if (padded.length >= limit) break;
    if (item.source !== 'CATEGORY' || picked.has(item.productId)) continue;
    padded.push(item);
    picked.add(item.productId);
  }
  for (const item of ranked) {
    if (padded.length >= Math.min(3, limit)) break;
    if (picked.has(item.productId)) continue;
    padded.push(item);
    picked.add(item.productId);
  }
  return padded.slice(0, limit);
}

function clusterKey(product: Product, source: Product): string {
  const specific = product.tags.filter((tag) => !source.tags.includes(tag)).sort();
  return specific[0] ?? product.category;
}

function priority(source: RelatedSource): number {
  const index = SOURCE_PRIORITY.indexOf(source);
  return index === -1 ? SOURCE_PRIORITY.length : index;
}
