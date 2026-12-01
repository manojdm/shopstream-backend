import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import type { OrderSummary, PendingOrder, ProductCard } from '@shopstream/contracts';

export interface PendingOrderRecord extends PendingOrder {
  summaryHash: string;
  createdAt: string;
  shownToUserAt: string | null;
}

export interface PublicTurn {
  role: 'user' | 'assistant';
  content: string;
  at: string;
}

export interface AssistantSession {
  id: string;
  customerEmail: string | null;
  publicMessages: PublicTurn[];
  llmMessages: ChatCompletionMessageParam[];
  seen: Map<string, ProductCard>;
  priceCents: Set<number>;
  pendingOrder: PendingOrderRecord | null;
  placedThisTurn: OrderSummary | null;
}

export function emptySession(id: string): AssistantSession {
  return {
    id,
    customerEmail: null,
    publicMessages: [],
    llmMessages: [],
    seen: new Map(),
    priceCents: new Set(),
    pendingOrder: null,
    placedThisTurn: null,
  };
}

export function rememberProduct(session: AssistantSession, card: ProductCard): void {
  session.seen.set(card.id, card);
  session.priceCents.add(card.priceCents);
}

export function rememberCents(session: AssistantSession, cents: number): void {
  session.priceCents.add(cents);
}

export function toPublicPending(order: PendingOrderRecord | null): PendingOrder | null {
  if (!order || order.status !== 'AWAITING_CONFIRMATION') return null;
  return {
    id: order.id,
    customerEmail: order.customerEmail,
    lines: order.lines,
    subtotal: order.subtotal,
    currency: order.currency,
    status: order.status,
  };
}
