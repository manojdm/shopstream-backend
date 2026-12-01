import type { IncomingMessage } from 'http';
import { randomUUID } from 'crypto';

/** Prefer the caller's id so logs, CLS, and problem bodies share one trace. */
export function requestIdFrom(req: IncomingMessage): string {
  const header = req.headers['x-request-id'];
  if (typeof header === 'string' && header.length > 0) return header;
  if (Array.isArray(header)) {
    const first = header.find((part) => part.length > 0);
    if (first) return first;
  }
  return randomUUID();
}
