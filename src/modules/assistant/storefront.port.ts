import type {
  Order,
  OrderPage,
  PlaceOrderRequest,
  Product,
  RelatedResponse,
  SemanticSearchRequest,
  SemanticSearchResponse,
} from '@shopstream/contracts';

export interface StorefrontProblem {
  code: string;
  detail: string;
  lines?: unknown;
}

export type StorefrontResult<T> = { ok: true; data: T } | { ok: false; problem: StorefrontProblem };

export interface StorefrontPort {
  search(body: SemanticSearchRequest): Promise<StorefrontResult<SemanticSearchResponse>>;
  product(id: string): Promise<StorefrontResult<Product>>;
  related(id: string, type: 'SIMILAR' | 'COMPLEMENT' | null): Promise<StorefrontResult<RelatedResponse>>;
  placeOrder(body: PlaceOrderRequest, idempotencyKey: string): Promise<StorefrontResult<Order>>;
  order(ref: string, customerEmail: string): Promise<StorefrontResult<Order>>;
  listOrders(customerEmail: string): Promise<StorefrontResult<OrderPage>>;
}

export const STOREFRONT = Symbol('STOREFRONT');
