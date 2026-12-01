import { sql } from 'drizzle-orm';
import { jsonb, pgTable, uuid } from 'drizzle-orm/pg-core';
import { citext, ts } from './custom-types';

export interface AssistantSessionBlob {
  publicMessages: { role: 'user' | 'assistant'; content: string; at: string }[];
  llmMessages: unknown[];
  seen: unknown[];
  priceCents: number[];
}

export const assistantSessions = pgTable('assistant_sessions', {
  id: uuid('id').primaryKey(),
  customerEmail: citext('customer_email'),
  messages: jsonb('messages')
    .$type<AssistantSessionBlob | unknown[]>()
    .notNull()
    .default(sql`'[]'::jsonb`),
  pendingOrder: jsonb('pending_order').$type<Record<string, unknown> | null>(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
  expiresAt: ts('expires_at').notNull(),
});
