import { Injectable, Logger } from '@nestjs/common';
import type {
  Order,
  OrderPage,
  PlaceOrderRequest,
  Product,
  RelatedResponse,
  SemanticSearchRequest,
  SemanticSearchResponse,
} from '@shopstream/contracts';
import { env } from '../../config/env';
import type { StorefrontPort, StorefrontProblem, StorefrontResult } from './storefront.port';

const TIMEOUT_MS = 5_000;

@Injectable()
export class StorefrontApiClient implements StorefrontPort {
  private readonly logger = new Logger(StorefrontApiClient.name);

  search(body: SemanticSearchRequest): Promise<StorefrontResult<SemanticSearchResponse>> {
    return this.request('POST', '/search/semantic', body);
  }

  product(id: string): Promise<StorefrontResult<Product>> {
    return this.request('GET', `/products/${encodeURIComponent(id)}`);
  }

  related(id: string, type: 'SIMILAR' | 'COMPLEMENT' | null): Promise<StorefrontResult<RelatedResponse>> {
    const query = type ? `?type=${encodeURIComponent(type)}` : '';
    return this.request('GET', `/products/${encodeURIComponent(id)}/related${query}`);
  }

  placeOrder(body: PlaceOrderRequest, idempotencyKey: string): Promise<StorefrontResult<Order>> {
    return this.request('POST', '/orders', body, { 'Idempotency-Key': idempotencyKey });
  }

  order(ref: string, customerEmail: string): Promise<StorefrontResult<Order>> {
    const query = `?customerEmail=${encodeURIComponent(customerEmail)}`;
    return this.request('GET', `/orders/${encodeURIComponent(ref)}${query}`);
  }

  listOrders(customerEmail: string): Promise<StorefrontResult<OrderPage>> {
    return this.request('GET', `/orders?customerEmail=${encodeURIComponent(customerEmail)}`);
  }

  private async request<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    headers?: Record<string, string>,
  ): Promise<StorefrontResult<T>> {
    const url = `${loopbackBase()}${path}`;
    try {
      const response = await fetch(url, {
        method,
        headers: {
          accept: 'application/json',
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const text = await response.text();
      const parsed = parseJson(text);
      if (!response.ok) {
        return { ok: false, problem: problemFrom(parsed, response.status) };
      }
      return { ok: true, data: parsed as T };
    } catch (error) {
      this.logger.warn({ err: error, method, path }, 'storefront loopback call failed');
      return {
        ok: false,
        problem: { code: 'INTERNAL_ERROR', detail: 'The storefront API did not respond.' },
      };
    }
  }
}

function loopbackBase(): string {
  const configured = process.env.SELF_API_BASE_URL?.trim();
  return (configured && configured.length > 0 ? configured : env.SELF_API_BASE_URL).replace(/\/$/, '');
}

function parseJson(text: string): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'invalid JSON';
    return { parseError: message };
  }
}

function problemFrom(value: unknown, status: number): StorefrontProblem {
  if (!value || typeof value !== 'object') {
    return { code: 'INTERNAL_ERROR', detail: `Storefront request failed (${status}).` };
  }
  const body = value as Record<string, unknown>;
  return {
    code: typeof body.code === 'string' ? body.code : 'INTERNAL_ERROR',
    detail: typeof body.detail === 'string' ? body.detail : `Storefront request failed (${status}).`,
    ...(body.lines === undefined ? {} : { lines: body.lines }),
  };
}
