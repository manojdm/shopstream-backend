export interface CoPurchaseHit {
  productId: string;
  count: number;
}

/** Read-only order facts other modules may use. They do not query the orders tables themselves. */
export interface OrderInsights {
  coPurchase(productId: string): Promise<CoPurchaseHit[]>;
}

export const ORDER_INSIGHTS = Symbol('ORDER_INSIGHTS');
