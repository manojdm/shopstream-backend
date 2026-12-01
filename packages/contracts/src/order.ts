import { z } from 'zod';
import { Email, PageQuery, pageOf } from './common';

export const OrderStatus = z.enum(['PLACED', 'CANCELLED']);
export const OrderSource = z.enum(['WEB', 'ASSISTANT']);

export const PlaceOrderRequest = z.object({
  customerEmail: Email,
  lines: z
    .array(
      z.object({
        productId: z.string().regex(/^PRD-\d{3,}$/),
        quantity: z.number().int().min(1).max(99),
      }),
    )
    .min(1)
    .max(50),
  source: OrderSource.default('WEB'),
  expectedSubtotalCents: z.number().int().min(0).optional(),
});

export const OrderLine = z.object({
  lineNo: z.number().int(),
  productId: z.string(),
  sku: z.string(),
  name: z.string(),
  imageUrl: z.string().nullable(),
  unitPrice: z.number(),
  unitPriceCents: z.number().int(),
  quantity: z.number().int(),
  lineTotal: z.number(),
  lineTotalCents: z.number().int(),
  currentProduct: z.object({ name: z.string(), price: z.number(), status: z.string() }).nullable(),
});

export const Order = z.object({
  id: z.string().uuid(),
  orderNumber: z.string(),
  customerEmail: z.string(),
  status: OrderStatus,
  source: OrderSource,
  currency: z.string(),
  subtotal: z.number(),
  subtotalCents: z.number().int(),
  itemCount: z.number().int(),
  lines: z.array(OrderLine),
  placedAt: z.string(),
  cancelledAt: z.string().nullable(),
  cancelReason: z.string().nullable(),
});

export const OrderSummary = Order.pick({
  id: true,
  orderNumber: true,
  status: true,
  subtotal: true,
  currency: true,
  itemCount: true,
  placedAt: true,
  source: true,
}).extend({ lineNames: z.array(z.string()) });

export const OrderListQuery = PageQuery.extend({
  customerEmail: Email,
  status: OrderStatus.optional(),
});

export const OrderRefQuery = z.object({ customerEmail: Email.optional() });

export const CancelOrderRequest = z.object({
  customerEmail: Email,
  reason: z.string().max(200).optional(),
});

export const OrderPage = pageOf(OrderSummary);

export type PlaceOrderRequest = z.infer<typeof PlaceOrderRequest>;
export type Order = z.infer<typeof Order>;
export type OrderSummary = z.infer<typeof OrderSummary>;
export type OrderLine = z.infer<typeof OrderLine>;
export type OrderStatus = z.infer<typeof OrderStatus>;
export type OrderSource = z.infer<typeof OrderSource>;
export type OrderListQuery = z.infer<typeof OrderListQuery>;
export type OrderRefQuery = z.infer<typeof OrderRefQuery>;
export type CancelOrderRequest = z.infer<typeof CancelOrderRequest>;
export type OrderPage = z.infer<typeof OrderPage>;
