import { char, index, pgTable, primaryKey, text, vector } from 'drizzle-orm/pg-core';
import { ts } from './custom-types';
import { products } from './catalog.schema';

export const productEmbeddings = pgTable(
  'product_embeddings',
  {
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    modelKey: text('model_key').notNull(),
    embedding: vector('embedding', { dimensions: 1536 }).notNull(),
    contentHash: char('content_hash', { length: 64 }).notNull(),
    embeddedText: text('embedded_text').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.modelKey] }),
    index('product_embeddings_hnsw')
      .using('hnsw', t.embedding.op('vector_cosine_ops'))
      .with({ m: 16, ef_construction: 64 }),
  ],
);
