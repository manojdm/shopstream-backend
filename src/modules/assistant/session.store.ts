import { Inject, Injectable } from '@nestjs/common';
import type {
  ChatCompletionMessageParam,
  ChatCompletionMessageToolCall,
} from 'openai/resources/chat/completions';
import { eq } from 'drizzle-orm';
import { ProductCard as ProductCardSchema } from '@shopstream/contracts';
import { z } from 'zod';
import { ASSISTANT } from '../../config/constants';
import { DRIZZLE, type Db } from '../../infrastructure/database/database.module';
import { assistantSessions, type AssistantSessionBlob } from '../../infrastructure/database/schema';
import {
  emptySession,
  rememberProduct,
  type AssistantSession,
  type PendingOrderRecord,
  type PublicTurn,
} from './session.types';

const PublicTurnSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  at: z.string(),
});

const PendingSchema = z.object({
  id: z.string(),
  customerEmail: z.string(),
  lines: z.array(
    z.object({
      productId: z.string(),
      name: z.string(),
      quantity: z.number().int(),
      unitPrice: z.number(),
    }),
  ),
  subtotal: z.number(),
  currency: z.string(),
  status: z.enum(['AWAITING_CONFIRMATION', 'PLACED', 'CANCELLED']),
  summaryHash: z.string(),
  createdAt: z.string(),
  shownToUserAt: z.string().nullable(),
});

const BlobSchema = z.object({
  publicMessages: z.array(PublicTurnSchema),
  llmMessages: z.array(z.unknown()),
  seen: z.array(ProductCardSchema).optional(),
  priceCents: z.array(z.number()).optional(),
});

@Injectable()
export class SessionStore {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  async load(id: string): Promise<AssistantSession | null> {
    const rows = await this.db.select().from(assistantSessions).where(eq(assistantSessions.id, id)).limit(1);
    const row = rows[0];
    if (!row) return null;
    if (row.expiresAt.getTime() <= Date.now()) return null;
    const session = emptySession(id);
    session.customerEmail = row.customerEmail;
    const blob = BlobSchema.safeParse(row.messages);
    if (blob.success) {
      session.publicMessages = blob.data.publicMessages;
      session.llmMessages = blob.data.llmMessages.flatMap(restoreLlmMessage);
      for (const card of blob.data.seen ?? []) rememberProduct(session, card);
      for (const cents of blob.data.priceCents ?? []) session.priceCents.add(cents);
    }
    const pending = PendingSchema.safeParse(row.pendingOrder);
    session.pendingOrder = pending.success ? pending.data : null;
    return session;
  }

  async save(session: AssistantSession): Promise<void> {
    const expiresAt = new Date(Date.now() + ASSISTANT.sessionTtlMinutes * 60_000);
    const messages: AssistantSessionBlob = {
      publicMessages: session.publicMessages,
      llmMessages: session.llmMessages,
      seen: [...session.seen.values()],
      priceCents: [...session.priceCents],
    };
    const values = {
      id: session.id,
      customerEmail: session.customerEmail,
      messages,
      pendingOrder: session.pendingOrder ? { ...session.pendingOrder } : null,
      expiresAt,
      updatedAt: new Date(),
    };
    await this.db
      .insert(assistantSessions)
      .values(values)
      .onConflictDoUpdate({
        target: assistantSessions.id,
        set: {
          customerEmail: values.customerEmail,
          messages: values.messages,
          pendingOrder: values.pendingOrder,
          expiresAt: values.expiresAt,
          updatedAt: values.updatedAt,
        },
      });
  }
}

function restoreLlmMessage(value: unknown): ChatCompletionMessageParam[] {
  if (!value || typeof value !== 'object') return [];
  const message = value as Record<string, unknown>;
  if (message.role === 'user' && typeof message.content === 'string') {
    return [{ role: 'user', content: message.content }];
  }
  if (
    message.role === 'tool' &&
    typeof message.tool_call_id === 'string' &&
    typeof message.content === 'string'
  ) {
    return [{ role: 'tool', tool_call_id: message.tool_call_id, content: message.content }];
  }
  if (message.role !== 'assistant') return [];
  const content = typeof message.content === 'string' || message.content === null ? message.content : '';
  const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls.flatMap(restoreToolCall) : [];
  if (toolCalls.length > 0) {
    return [{ role: 'assistant', content, tool_calls: toolCalls }];
  }
  return [{ role: 'assistant', content: content ?? '' }];
}

function restoreToolCall(value: unknown): ChatCompletionMessageToolCall[] {
  if (!value || typeof value !== 'object') return [];
  const call = value as Record<string, unknown>;
  const fn = call.function;
  if (call.type !== 'function' || typeof call.id !== 'string' || !fn || typeof fn !== 'object') return [];
  const name = (fn as Record<string, unknown>).name;
  const args = (fn as Record<string, unknown>).arguments;
  if (typeof name !== 'string' || typeof args !== 'string') return [];
  return [{ id: call.id, type: 'function', function: { name, arguments: args } }];
}

export function trimPublic(messages: PublicTurn[]): PublicTurn[] {
  const cap = ASSISTANT.historyTurns * 2;
  return messages.length <= cap ? messages : messages.slice(messages.length - cap);
}

export type { PendingOrderRecord };
