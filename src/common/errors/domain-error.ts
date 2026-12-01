import type { ErrorCode, StockIssue } from '@shopstream/contracts';

export class DomainError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly status: number,
    readonly detail: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(detail);
    this.name = new.target.name;
  }
}

export class NotFoundError extends DomainError {
  constructor(
    code: Extract<ErrorCode, 'PRODUCT_NOT_FOUND' | 'ORDER_NOT_FOUND' | 'SESSION_NOT_FOUND'>,
    detail: string,
  ) {
    super(code, 404, detail);
  }
}

export class InsufficientStockError extends DomainError {
  constructor(lines: StockIssue[]) {
    const detail =
      lines.length === 1
        ? "1 item in your order can't be fulfilled."
        : `${lines.length} items in your order can't be fulfilled.`;
    super('INSUFFICIENT_STOCK', 409, detail, { lines });
  }
}

export class PriceChangedError extends DomainError {
  constructor(subtotalCents: number) {
    super(
      'PRICE_CHANGED',
      409,
      'The total changed before the order was placed. Review the new total and try again.',
      {
        subtotalCents,
      },
    );
  }
}

export class IdempotencyKeyReusedError extends DomainError {
  constructor() {
    super(
      'IDEMPOTENCY_KEY_REUSED',
      422,
      'This idempotency key was already used for a different order request.',
    );
  }
}

export class OrderNotCancellableError extends DomainError {
  constructor() {
    super('ORDER_NOT_CANCELLABLE', 409, 'This order can no longer be cancelled.');
  }
}

export class ServiceUnavailableError extends DomainError {
  constructor(code: Extract<ErrorCode, 'SEARCH_UNAVAILABLE' | 'ASSISTANT_UNAVAILABLE'>, detail: string) {
    super(code, 503, detail);
  }
}
