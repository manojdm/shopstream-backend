import { z } from 'zod';

export const ErrorCode = z.enum([
  'VALIDATION_FAILED',
  'PRODUCT_NOT_FOUND',
  'ORDER_NOT_FOUND',
  'SESSION_NOT_FOUND',
  'INSUFFICIENT_STOCK',
  'PRODUCT_UNAVAILABLE',
  'PRICE_CHANGED',
  'ORDER_NOT_CANCELLABLE',
  'IDEMPOTENCY_KEY_REUSED',
  'RATE_LIMITED',
  'SEARCH_UNAVAILABLE',
  'ASSISTANT_UNAVAILABLE',
  'UNAUTHORIZED',
  'NOT_FOUND',
  'INTERNAL_ERROR',
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

export const StockIssue = z.object({
  productId: z.string(),
  name: z.string().nullable(),
  requested: z.number().int(),
  available: z.number().int(),
});
export type StockIssue = z.infer<typeof StockIssue>;

export const ProblemDetails = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  code: ErrorCode,
  detail: z.string(),
  traceId: z.string().optional(),
  errors: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  lines: z.array(StockIssue).optional(),
});
export type ProblemDetails = z.infer<typeof ProblemDetails>;

export const Email = z.string().trim().toLowerCase().pipe(z.email());

export const PageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const pageOf = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    page: z.number().int(),
    pageSize: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  });
