import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { EMBEDDING_MODEL_KEY } from '../../config/constants';
import { DRIZZLE, type Db } from '../../infrastructure/database/database.module';
import { productEmbeddings, products } from '../../infrastructure/database/schema';

@Injectable()
export class EmbeddingSourceRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  products(productIds?: string[]) {
    return this.db
      .select({
        id: products.id,
        name: products.name,
        category: products.category,
        shortDescription: products.shortDescription,
        description: products.description,
        tags: products.tags,
        attributes: products.attributes,
      })
      .from(products)
      .where(productIds ? inArray(products.id, productIds) : undefined);
  }

  async contentHashes(productIds?: string[]): Promise<Map<string, string>> {
    const stored = await this.db
      .select({ productId: productEmbeddings.productId, contentHash: productEmbeddings.contentHash })
      .from(productEmbeddings)
      .where(
        productIds
          ? and(
              eq(productEmbeddings.modelKey, EMBEDDING_MODEL_KEY),
              inArray(productEmbeddings.productId, productIds),
            )
          : eq(productEmbeddings.modelKey, EMBEDDING_MODEL_KEY),
      );
    return new Map(stored.map((row) => [row.productId, row.contentHash.trim()]));
  }
}
