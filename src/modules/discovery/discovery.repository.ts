import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../../infrastructure/database/database.module';
import { complementRules, productRelations } from '../../infrastructure/database/schema';

export interface ComplementRuleRow {
  sourceCategory: 'ELECTRONICS' | 'APPAREL' | 'HOME' | null;
  sourceTag: string | null;
  targetCategory: 'ELECTRONICS' | 'APPAREL' | 'HOME' | null;
  targetTag: string;
  weight: number;
  reasonTemplate: string;
}

export interface StoredRelation {
  productId: string;
  score: number;
  reason: string;
}

@Injectable()
export class DiscoveryRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  async rules(): Promise<ComplementRuleRow[]> {
    return this.db
      .select({
        sourceCategory: complementRules.sourceCategory,
        sourceTag: complementRules.sourceTag,
        targetCategory: complementRules.targetCategory,
        targetTag: complementRules.targetTag,
        weight: complementRules.weight,
        reasonTemplate: complementRules.reasonTemplate,
      })
      .from(complementRules);
  }

  async llmComplements(productId: string): Promise<StoredRelation[]> {
    return this.db
      .select({
        productId: productRelations.relatedProductId,
        score: productRelations.score,
        reason: productRelations.reason,
      })
      .from(productRelations)
      .where(
        and(
          eq(productRelations.productId, productId),
          eq(productRelations.type, 'COMPLEMENT'),
          eq(productRelations.source, 'LLM'),
        ),
      );
  }

  async llmContentHash(productId: string): Promise<string | null> {
    const rows = await this.db
      .select({ hash: productRelations.sourceContentHash })
      .from(productRelations)
      .where(
        and(
          eq(productRelations.productId, productId),
          eq(productRelations.type, 'COMPLEMENT'),
          eq(productRelations.source, 'LLM'),
        ),
      )
      .limit(1);
    return rows[0]?.hash?.trim() ?? null;
  }

  async replaceLlmComplements(
    productId: string,
    contentHash: string,
    rows: { productId: string; score: number; reason: string }[],
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .delete(productRelations)
        .where(
          and(
            eq(productRelations.productId, productId),
            eq(productRelations.type, 'COMPLEMENT'),
            eq(productRelations.source, 'LLM'),
          ),
        );
      if (rows.length === 0) return;
      await tx.insert(productRelations).values(
        rows.map((row) => ({
          productId,
          relatedProductId: row.productId,
          type: 'COMPLEMENT' as const,
          source: 'LLM' as const,
          score: row.score,
          reason: row.reason,
          generatorVersion: COMPLEMENT_GENERATOR_VERSION,
          sourceContentHash: contentHash,
        })),
      );
    });
  }
}

export const COMPLEMENT_GENERATOR_VERSION = 'llm-complements-v1';
