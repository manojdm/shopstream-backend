import { sql } from 'drizzle-orm';
import {
  char,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { products } from './catalog.schema';
import { citext, ts } from './custom-types';

export const orderStatus = pgEnum('order_status', ['PLACED', 'CANCELLED']);
export const orderSource = pgEnum('order_source', ['WEB', 'ASSISTANT']);

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderNumber: text('order_number').notNull().unique(),
    customerEmail: citext('customer_email').notNull(),
    status: orderStatus('status').notNull().default('PLACED'),
    currency: char('currency', { length: 3 }).notNull().default('USD'),
    subtotalCents: integer('subtotal_cents').notNull(),
    itemCount: integer('item_count').notNull(),
    source: orderSource('source').notNull().default('WEB'),
    placedAt: ts('placed_at').notNull().defaultNow(),
    cancelledAt: ts('cancelled_at'),
    cancelReason: text('cancel_reason'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    check('orders_subtotal_nonneg', sql`${t.subtotalCents} >= 0`),
    check('orders_item_count_positive', sql`${t.itemCount} > 0`),
    index('orders_customer_created').on(t.customerEmail, t.createdAt.desc()),
  ],
);

export const orderLines = pgTable(
  'order_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    lineNo: smallint('line_no').notNull(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    skuSnapshot: text('sku_snapshot').notNull(),
    nameSnapshot: text('name_snapshot').notNull(),
    imageUrlSnapshot: text('image_url_snapshot'),
    unitPriceCents: integer('unit_price_cents').notNull(),
    quantity: integer('quantity').notNull(),
    lineTotalCents: integer('line_total_cents').notNull(),
  },
  (t) => [
    check('order_lines_unit_price_nonneg', sql`${t.unitPriceCents} >= 0`),
    check('order_lines_quantity_positive', sql`${t.quantity} > 0`),
    check('order_lines_total_nonneg', sql`${t.lineTotalCents} >= 0`),
    unique('order_lines_order_product').on(t.orderId, t.productId),
    unique('order_lines_order_line_no').on(t.orderId, t.lineNo),
    index('order_lines_product').on(t.productId),
  ],
);

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    key: text('key').notNull(),
    scope: text('scope').notNull(),
    requestHash: char('request_hash', { length: 64 }).notNull(),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'cascade' }),
    createdAt: ts('created_at').notNull().defaultNow(),
    expiresAt: ts('expires_at')
      .notNull()
      .default(sql`now() + interval '24 hours'`),
  },
  (t) => [primaryKey({ columns: [t.scope, t.key] })],
);
