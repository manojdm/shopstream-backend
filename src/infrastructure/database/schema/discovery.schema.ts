import { sql } from 'drizzle-orm';
import { char, check, pgEnum, pgTable, primaryKey, real, serial, text } from 'drizzle-orm/pg-core';
import { productCategory, products } from './catalog.schema';
import { ts } from './custom-types';

export const relatedType = pgEnum('related_type', ['SIMILAR', 'COMPLEMENT']);
export const relatedSource = pgEnum('related_source', ['VECTOR', 'CATEGORY', 'RULE', 'LLM', 'CO_PURCHASE']);

export const complementRules = pgTable(
  'complement_rules',
  {
    id: serial('id').primaryKey(),
    sourceCategory: productCategory('source_category'),
    sourceTag: text('source_tag'),
    targetCategory: productCategory('target_category'),
    targetTag: text('target_tag').notNull(),
    weight: real('weight').notNull().default(1),
    reasonTemplate: text('reason_template').notNull(),
  },
  (t) => [
    check('complement_rules_source', sql`${t.sourceCategory} IS NOT NULL OR ${t.sourceTag} IS NOT NULL`),
  ],
);

export const productRelations = pgTable(
  'product_relations',
  {
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    relatedProductId: text('related_product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    type: relatedType('type').notNull(),
    source: relatedSource('source').notNull(),
    score: real('score').notNull(),
    reason: text('reason').notNull(),
    generatorVersion: text('generator_version').notNull(),
    sourceContentHash: char('source_content_hash', { length: 64 }),
    computedAt: ts('computed_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.relatedProductId, t.type, t.source] }),
    check('product_relations_not_self', sql`${t.productId} <> ${t.relatedProductId}`),
  ],
);
