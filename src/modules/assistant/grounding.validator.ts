import type { ProductCard } from '@shopstream/contracts';
import { dollarsToCents } from '../../common/money';
import type { PendingOrderRecord } from './session.types';

const PRODUCT_ID = /PRD-\d+/g;
const DOLLAR = /\$(\d{1,6}(?:\.\d{1,2})?)/g;

export class GroundingValidator {
  /** Unknown catalog ids or prices that are not in the live tool results fail closed. */
  validate(reply: string, seenIds: ReadonlySet<string>, priceCents: ReadonlySet<number>): boolean {
    const ids = reply.match(PRODUCT_ID) ?? [];
    for (const id of ids) {
      if (!seenIds.has(id)) return false;
    }
    for (const match of reply.matchAll(DOLLAR)) {
      const raw = match[1];
      if (!raw) continue;
      const cents = dollarsToCents(Number(raw));
      if (!priceCents.has(cents)) return false;
    }
    return true;
  }
}

export function safeReply(seen: ProductCard[], pending: PendingOrderRecord | null): string {
  if (pending && pending.status === 'AWAITING_CONFIRMATION') {
    const lines = pending.lines
      .map((line) => `${line.quantity} × ${line.name} (${line.productId})`)
      .join(', ');
    return `Please confirm this order for ${pending.customerEmail}: ${lines}. The total is on the card.`;
  }
  if (seen.length === 0) {
    return "I couldn't match that to the catalog. Try the search box with a few product words.";
  }
  const names = seen
    .slice(0, 4)
    .map((product) => `${product.name} (${product.id})`)
    .join(', ');
  return `Here are products from the catalog: ${names}. Prices are on the cards.`;
}
