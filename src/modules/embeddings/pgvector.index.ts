import { Inject, Injectable } from '@nestjs/common';
import { and, asc, cosineDistance, eq, gte, lte, ne, notInArray, sql, type SQL } from 'drizzle-orm';
import { EMBEDDING_MODEL_KEY } from '../../config/constants';
import { DRIZZLE, type Db } from '../../infrastructure/database/database.module';
import { productEmbeddings, products } from '../../infrastructure/database/schema';
import type { VectorFilter, VectorHit, VectorIndex, VectorQueryOptions } from './vector-index.port';

@Injectable()
export class PgVectorIndex implements VectorIndex {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  async upsert(
    items: { productId: string; vector: number[]; contentHash: string; text: string }[],
  ): Promise<void> {
    if (items.length === 0) return;
    await this.db
      .insert(productEmbeddings)
      .values(
        items.map((item) => ({
          productId: item.productId,
          modelKey: EMBEDDING_MODEL_KEY,
          embedding: item.vector,
          contentHash: item.contentHash,
          embeddedText: item.text,
        })),
      )
      .onConflictDoUpdate({
        target: [productEmbeddings.productId, productEmbeddings.modelKey],
        set: {
          embedding: sql.raw('excluded."embedding"'),
          contentHash: sql.raw('excluded."content_hash"'),
          embeddedText: sql.raw('excluded."embedded_text"'),
          updatedAt: sql`now()`,
        },
      });
  }

  async knnByVector(vector: number[], opts: VectorQueryOptions): Promise<VectorHit[]> {
    const distance = cosineDistance(productEmbeddings.embedding, vector);
    const rows = await this.db
      .select({ productId: productEmbeddings.productId, distance })
      .from(productEmbeddings)
      .innerJoin(products, eq(products.id, productEmbeddings.productId))
      .where(and(...this.filters(opts.filter, opts.excludeIds)))
      .orderBy(asc(distance), asc(productEmbeddings.productId))
      .limit(opts.k);
    return rows.map((row) => ({ productId: row.productId, distance: asNumber(row.distance) }));
  }

  async knnByProduct(productId: string, opts: VectorQueryOptions): Promise<VectorHit[]> {
    const distance = sql<number>`${productEmbeddings.embedding} <=> (
      select embedding from product_embeddings
      where product_id = ${productId} and model_key = ${EMBEDDING_MODEL_KEY}
    )`;
    const rows = await this.db
      .select({ productId: productEmbeddings.productId, distance })
      .from(productEmbeddings)
      .innerJoin(products, eq(products.id, productEmbeddings.productId))
      .where(
        and(
          ...this.filters(opts.filter, opts.excludeIds),
          ne(productEmbeddings.productId, productId),
          sql`exists (
            select 1 from product_embeddings
            where product_id = ${productId} and model_key = ${EMBEDDING_MODEL_KEY}
          )`,
        ),
      )
      .orderBy(asc(distance), asc(productEmbeddings.productId))
      .limit(opts.k);
    return rows.map((row) => ({ productId: row.productId, distance: asNumber(row.distance) }));
  }

  async coverage(): Promise<{ indexed: number; total: number; modelKey: string }> {
    const [indexed] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(productEmbeddings)
      .where(eq(productEmbeddings.modelKey, EMBEDDING_MODEL_KEY));
    const [total] = await this.db.select({ count: sql<number>`count(*)::int` }).from(products);
    return {
      indexed: asNumber(indexed?.count ?? 0),
      total: asNumber(total?.count ?? 0),
      modelKey: EMBEDDING_MODEL_KEY,
    };
  }

  private filters(filter: VectorFilter | undefined, excludeIds: string[] | undefined): SQL[] {
    const conditions: SQL[] = [
      eq(productEmbeddings.modelKey, EMBEDDING_MODEL_KEY),
      ne(products.status, 'ARCHIVED'),
    ];
    if (filter?.category) conditions.push(eq(products.category, filter.category));
    if (filter?.minPriceCents !== undefined) conditions.push(gte(products.priceCents, filter.minPriceCents));
    if (filter?.maxPriceCents !== undefined) conditions.push(lte(products.priceCents, filter.maxPriceCents));
    if (filter?.inStockOnly) conditions.push(eq(products.status, 'ACTIVE'));
    if (excludeIds && excludeIds.length > 0)
      conditions.push(notInArray(productEmbeddings.productId, excludeIds));
    return conditions;
  }
}

function asNumber(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) throw new Error('expected a finite number from the vector index');
  return parsed;
}
