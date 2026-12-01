import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ComplementGenerateResult, Product } from '@shopstream/contracts';
import { z } from 'zod';
import {
  EMBEDDING_GATEWAY,
  type EmbeddingGateway,
} from '../../infrastructure/ai/embedding/embedding.gateway';
import { LLM_GATEWAY, type LlmGateway } from '../../infrastructure/ai/llm/llm.gateway';
import { CatalogReader } from '../catalog/catalog.reader';
import { EmbeddingTextBuilder } from '../embeddings/embedding-text.builder';
import { VECTOR_INDEX, type VectorIndex } from '../embeddings/vector-index.port';
import { DiscoveryRepository } from './discovery.repository';

const NeedsSchema = z.object({
  needs: z
    .array(z.object({ phrase: z.string(), reason: z.string() }))
    .min(3)
    .max(5),
});

const SIMILARITY_FLOOR = 0.35;
const SUBSTITUTE_SIMILARITY = 0.8;
const PER_PHRASE = 2;
const LLM_TIMEOUT_MS = 20_000;

@Injectable()
export class ComplementGeneratorService {
  private readonly logger = new Logger(ComplementGeneratorService.name);

  constructor(
    @Inject(LLM_GATEWAY) private readonly llm: LlmGateway,
    @Inject(EMBEDDING_GATEWAY) private readonly embeddings: EmbeddingGateway,
    @Inject(VECTOR_INDEX) private readonly vectors: VectorIndex,
    private readonly catalog: CatalogReader,
    private readonly text: EmbeddingTextBuilder,
    private readonly discovery: DiscoveryRepository,
  ) {}

  async generate(): Promise<ComplementGenerateResult> {
    if (!this.llm.isAvailable() || !this.embeddings.isAvailable()) {
      this.logger.warn('skipping complement generation: the language model or embeddings are not available');
      return { generated: 0, skipped: 0 };
    }
    const page = await this.catalog.list({ page: 1, pageSize: 50, sort: 'name' });
    const products = await this.catalog.getByIds(page.items.map((item) => item.id));
    let generated = 0;
    let skipped = 0;
    for (const product of products) {
      if (product.status === 'ARCHIVED') continue;
      const outcome = await this.one(product);
      if (outcome === 'skipped') skipped += 1;
      if (outcome === 'generated') generated += 1;
    }
    return { generated, skipped };
  }

  private async one(product: Product): Promise<'generated' | 'skipped' | 'failed'> {
    const built = this.text.build(product);
    const current = await this.discovery.llmContentHash(product.id);
    if (current === built.contentHash) return 'skipped';
    try {
      const needs = await this.llm.completeJson({
        system: complementPrompt(built.text),
        user: 'List the complementary needs.',
        schema: NeedsSchema,
        schemaName: 'complement_needs',
        timeoutMs: LLM_TIMEOUT_MS,
      });
      const phrases = needs.needs
        .map((need) => ({ phrase: need.phrase.trim(), reason: need.reason.trim() }))
        .filter((need) => need.phrase.length > 0 && need.reason.length > 0)
        .slice(0, 5);
      const vectors = await this.embeddings.embedBatch(phrases.map((need) => need.phrase));
      const chosen = new Map<string, { productId: string; score: number; reason: string }>();
      for (let index = 0; index < phrases.length; index += 1) {
        const vector = vectors[index];
        const phrase = phrases[index];
        if (!vector || !phrase) continue;
        const hits = await this.ground(product, vector, phrase.reason);
        for (const hit of hits) {
          const existing = chosen.get(hit.productId);
          if (!existing || hit.score > existing.score) chosen.set(hit.productId, hit);
        }
      }
      await this.discovery.replaceLlmComplements(product.id, built.contentHash, [...chosen.values()]);
      return 'generated';
    } catch (error) {
      this.logger.warn({ err: error, productId: product.id }, 'complement generation failed');
      return 'failed';
    }
  }

  private async ground(
    source: Product,
    vector: number[],
    reason: string,
  ): Promise<{ productId: string; score: number; reason: string }[]> {
    const hits = await this.vectors.knnByVector(vector, { k: 5, excludeIds: [source.id] });
    const products = await this.catalog.getByIds(hits.map((hit) => hit.productId));
    const byId = new Map(products.map((product) => [product.id, product]));
    const ranked: { productId: string; score: number; reason: string }[] = [];
    for (const hit of hits) {
      const product = byId.get(hit.productId);
      if (!product || product.status === 'ARCHIVED' || product.id === source.id) continue;
      const similarity = Math.max(0, Math.min(1, 1 - hit.distance));
      if (similarity < SIMILARITY_FLOOR) continue;
      if (product.category === source.category && similarity > SUBSTITUTE_SIMILARITY) continue;
      const penalty = product.category === source.category ? 1 - 0.5 * similarity : 1;
      ranked.push({
        productId: product.id,
        score: Math.round(similarity * penalty * 10_000) / 10_000,
        reason,
      });
    }
    ranked.sort((left, right) => right.score - left.score || left.productId.localeCompare(right.productId));
    return ranked.slice(0, PER_PHRASE);
  }
}

function complementPrompt(embeddingText: string): string {
  return [
    'A shopper is buying this product:',
    embeddingText,
    'List 3-5 complementary needs: things a shopper would use TOGETHER with it, from a DIFFERENT product type (not alternatives or substitutes).',
    'For each: phrase = a short catalog-style search phrase (no brands, no product names); reason = one friendly sentence under 12 words shown to the shopper.',
  ].join('\n');
}
