import { z } from 'zod';
import { Email } from './common';
import { ProductCard } from './product';
import { OrderSummary } from './order';

export const ChatAction = z.object({
  type: z.enum(['CONFIRM_ORDER', 'CANCEL_PENDING']),
  pendingOrderId: z.string(),
});

export const ChatRequest = z.object({
  sessionId: z.string().uuid(),
  message: z.string().trim().max(1000).default(''),
  customerEmail: Email.optional(),
  action: ChatAction.nullable().default(null),
});

export const PendingOrder = z.object({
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
});

export const ToolCallTrace = z.object({
  name: z.string(),
  args: z.record(z.string(), z.unknown()),
  status: z.enum(['OK', 'ERROR', 'BLOCKED']),
  durationMs: z.number().int(),
});

export const ChatResponse = z.object({
  sessionId: z.string(),
  reply: z.string(),
  toolCalls: z.array(ToolCallTrace),
  suggestedProducts: z.array(ProductCard),
  pendingOrder: PendingOrder.nullable(),
  placedOrder: OrderSummary.nullable(),
  degraded: z.boolean(),
});

export const ChatHistory = z.object({
  sessionId: z.string(),
  messages: z.array(
    z.object({
      role: z.enum(['user', 'assistant']),
      content: z.string(),
      at: z.string(),
    }),
  ),
  pendingOrder: PendingOrder.nullable(),
});

export type ChatRequest = z.infer<typeof ChatRequest>;
export type ChatResponse = z.infer<typeof ChatResponse>;
export type PendingOrder = z.infer<typeof PendingOrder>;
export type ChatAction = z.infer<typeof ChatAction>;
export type ToolCallTrace = z.infer<typeof ToolCallTrace>;
export type ChatHistory = z.infer<typeof ChatHistory>;
