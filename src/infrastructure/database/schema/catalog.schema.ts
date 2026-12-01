import { sql } from 'drizzle-orm';
import { char, check, index, integer, jsonb, pgEnum, pgTable, text } from 'drizzle-orm/pg-core';
import { ts, tsvector } from './custom-types';

export const productCategory = pgEnum('product_category', ['ELECTRONICS', 'APPAREL', 'HOME']);
export const productStatus = pgEnum('product_status', ['ACTIVE', 'OUT_OF_STOCK', 'ARCHIVED']);

export const products = pgTable(
  'products',
  {
    id: text('id').primaryKey(),
    sku: text('sku').notNull().unique(),
    name: text('name').notNull(),
    shortDescription: text('short_description').notNull(),
    description: text('description').notNull(),
    category: productCategory('category').notNull(),
    priceCents: integer('price_cents').notNull(),
    currency: char('currency', { length: 3 }).notNull().default('USD'),
    stockLevel: integer('stock_level').notNull(),
    tags: text('tags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    attributes: jsonb('attributes').$type<Record<string, string | number>>().notNull().default({}),
    imageUrl: text('image_url'),
    status: productStatus('status').notNull().default('ACTIVE'),
    version: integer('version').notNull().default(1),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    searchTsv: tsvector('search_tsv').generatedAlwaysAs(sql`
      setweight(to_tsvector('english', coalesce(name, '')), 'A') ||
      setweight(to_tsvector('english', immutable_array_to_string(tags, ' ')), 'B') ||
      setweight(to_tsvector('english', coalesce(short_description, '')), 'C') ||
      setweight(to_tsvector('english', coalesce(description, '')), 'D')`),
  },
  (t) => [
    check('products_price_nonneg', sql`${t.priceCents} >= 0`),
    check('products_stock_nonneg', sql`${t.stockLevel} >= 0`),
    index('products_search_tsv_gin').using('gin', t.searchTsv),
    index('products_name_trgm').using('gin', t.name.op('gin_trgm_ops')),
    index('products_tags_gin').using('gin', t.tags),
    index('products_cat_status').on(t.category, t.status),
    index('products_price').on(t.priceCents),
  ],
);
