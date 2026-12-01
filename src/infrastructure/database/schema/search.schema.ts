import { sql } from 'drizzle-orm';
import { bigserial, integer, jsonb, pgTable, real, text } from 'drizzle-orm/pg-core';
import { ts } from './custom-types';

export const searchEvents = pgTable('search_events', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  query: text('query').notNull(),
  normalizedQuery: text('normalized_query').notNull(),
  requestedMode: text('requested_mode').notNull(),
  servedMode: text('served_mode').notNull(),
  fallbackReason: text('fallback_reason'),
  filters: jsonb('filters')
    .$type<Record<string, unknown>>()
    .notNull()
    .default(sql`'{}'::jsonb`),
  interpretation: jsonb('interpretation').$type<Record<string, unknown>>(),
  resultIds: text('result_ids').array().notNull(),
  topSimilarity: real('top_similarity'),
  latencyMs: integer('latency_ms').notNull(),
  sessionId: text('session_id'),
  createdAt: ts('created_at').notNull().defaultNow(),
});
