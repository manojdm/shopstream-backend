import { randomUUID } from 'crypto';
import { Injectable } from '@nestjs/common';
import type { ChatCompletionTool } from 'openai/resources/chat/completions';
import type { Order, OrderSummary, Product, ProductCard } from '@shopstream/contracts';
import { z } from 'zod';
import { canonicalJson, sha256 } from '../../common/hashing';
import { centsToAmount, dollarsToCents } from '../../common/money';
import { ConfirmationGate } from './confirmation.gate';
import {
  rememberCents,
  rememberProduct,
  type AssistantSession,
  type PendingOrderRecord,
} from './session.types';
import type { StorefrontPort } from './storefront.port';

const Category = z.enum(['ELECTRONICS', 'APPAREL', 'HOME']);

const SearchProductsInput = z.object({
  query: z.string().min(1).max(200),
  category: Category.nullable(),
  maxPrice: z.number().min(0).nullable(),
  limit: z.number().int().min(1).max(12).nullable(),
});

const GetProductInput = z.object({ productId: z.string() });

const GetRelatedInput = z.object({
  productId: z.string(),
  type: z.enum(['SIMILAR', 'COMPLEMENT']).nullable(),
});

const PrepareOrderInput = z.object({
  customerEmail: z.string(),
  lines: z
    .array(
      z.object({
        productId: z.string(),
        quantity: z.number().int().min(1).max(99),
      }),
    )
    .min(1)
    .max(20),
});

const PlaceOrderInput = z.object({ pendingOrderId: z.string() });

const GetOrderInput = z.object({
  orderNumber: z.string(),
  customerEmail: z.string(),
});

const ListOrdersInput = z.object({ customerEmail: z.string() });

export interface ToolCallInput {
  id: string;
  name: string;
  arguments: string;
}

export interface ToolContext {
  api: StorefrontPort;
  session: AssistantSession;
  turnStartedAt: Date;
  userMessage: string;
  confirmedByAction: boolean;
}

export interface ToolTrace {
  name: string;
  args: Record<string, unknown>;
  status: 'OK' | 'ERROR' | 'BLOCKED';
  durationMs: number;
}

export interface ToolRun {
  trace: ToolTrace;
  model: unknown;
  products: ProductCard[];
}

interface ToolDefinition {
  name: string;
  description: string;
  input: z.ZodType;
  execute(
    input: unknown,
    ctx: ToolContext,
  ): Promise<{ model: unknown; products: ProductCard[]; status: ToolTrace['status'] }>;
}

@Injectable()
export class ToolRegistry {
  private readonly gate = new ConfirmationGate();
  private readonly tools: ToolDefinition[];

  constructor() {
    this.tools = [
      searchTool(),
      productTool(),
      relatedTool(),
      prepareTool(),
      placeTool(this.gate),
      orderTool(),
      listTool(),
    ];
  }

  schemas(): ChatCompletionTool[] {
    return this.tools.map((tool) => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: parameters(tool.input),
        strict: true,
      },
    }));
  }

  async run(call: ToolCallInput, ctx: ToolContext): Promise<ToolRun> {
    const started = Date.now();
    const tool = this.tools.find((item) => item.name === call.name);
    const args = parseArgs(call.arguments);
    if (!tool) {
      return done(
        call.name,
        args,
        'ERROR',
        started,
        { error: { code: 'VALIDATION_FAILED', detail: 'Unknown tool.' } },
        [],
      );
    }
    const parsed = tool.input.safeParse(args);
    if (!parsed.success) {
      return done(
        tool.name,
        args,
        'ERROR',
        started,
        { error: { code: 'VALIDATION_FAILED', detail: 'The tool arguments are invalid.' } },
        [],
      );
    }
    try {
      const result = await tool.execute(parsed.data, ctx);
      return done(tool.name, args, result.status, started, result.model, result.products);
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Tool failed.';
      return done(tool.name, args, 'ERROR', started, { error: { code: 'INTERNAL_ERROR', detail } }, []);
    }
  }
}

function searchTool(): ToolDefinition {
  return {
    name: 'searchProducts',
    description:
      'Search the live catalog. Call this before naming products. category, maxPrice (dollars), and limit are required; pass null when the shopper did not set them.',
    input: SearchProductsInput,
    async execute(input, ctx) {
      const args = SearchProductsInput.parse(input);
      const result = await ctx.api.search({
        query: args.query,
        limit: args.limit ?? 8,
        mode: 'HYBRID',
        filters: {
          ...(args.category ? { category: args.category } : {}),
          ...(args.maxPrice === null ? {} : { maxPrice: args.maxPrice }),
          inStockOnly: false,
        },
        interpret: true,
        sessionId: ctx.session.id,
      });
      if (!result.ok) return { model: { error: result.problem }, products: [], status: 'ERROR' };
      const cards = result.data.results.map((row) => row.product);
      for (const card of cards) rememberProduct(ctx.session, card);
      return {
        status: 'OK',
        products: cards,
        model: {
          products: cards.map((card) => ({
            id: card.id,
            name: card.name,
            price: card.price,
            currency: card.currency,
            stockLevel: card.stockLevel,
            category: card.category,
          })),
        },
      };
    },
  };
}

function productTool(): ToolDefinition {
  return {
    name: 'getProduct',
    description: 'Load one live product by id, including price and stock.',
    input: GetProductInput,
    async execute(input, ctx) {
      const args = GetProductInput.parse(input);
      const result = await ctx.api.product(args.productId);
      if (!result.ok) return { model: { error: result.problem }, products: [], status: 'ERROR' };
      rememberProduct(ctx.session, result.data);
      return { status: 'OK', products: [result.data], model: compactProduct(result.data) };
    },
  };
}

function relatedTool(): ToolDefinition {
  return {
    name: 'getRelated',
    description: 'Find similar products or complements. type is SIMILAR, COMPLEMENT, or null for both.',
    input: GetRelatedInput,
    async execute(input, ctx) {
      const args = GetRelatedInput.parse(input);
      const result = await ctx.api.related(args.productId, args.type);
      if (!result.ok) return { model: { error: result.problem }, products: [], status: 'ERROR' };
      const ids = [...(result.data.similar ?? []), ...(result.data.complement ?? [])].map(
        (item) => item.productId,
      );
      const cards: ProductCard[] = [];
      for (const id of ids.slice(0, 4)) {
        const product = await ctx.api.product(id);
        if (!product.ok) continue;
        rememberProduct(ctx.session, product.data);
        cards.push(product.data);
      }
      return {
        status: 'OK',
        products: cards,
        model: { items: cards.map((card) => compactProduct(card)) },
      };
    },
  };
}

function prepareTool(): ToolDefinition {
  return {
    name: 'prepareOrder',
    description:
      'Draft an order from product ids and quantities using live prices. Does not place the order or change stock. Ask the shopper to confirm on a later message.',
    input: PrepareOrderInput,
    async execute(input, ctx) {
      const args = PrepareOrderInput.parse(input);
      const lines: PendingOrderRecord['lines'] = [];
      for (const line of args.lines) {
        const product = await ctx.api.product(line.productId);
        if (!product.ok) return { model: { error: product.problem }, products: [], status: 'ERROR' };
        if (product.data.status !== 'ACTIVE' || product.data.stockLevel < line.quantity) {
          return {
            status: 'ERROR',
            products: [],
            model: {
              error: {
                code: 'INSUFFICIENT_STOCK',
                detail: `${product.data.name} does not have enough stock.`,
                lines: [{ productId: product.data.id, available: product.data.stockLevel }],
              },
            },
          };
        }
        rememberProduct(ctx.session, product.data);
        lines.push({
          productId: product.data.id,
          name: product.data.name,
          quantity: line.quantity,
          unitPrice: product.data.price,
        });
      }
      const subtotalCents = lines.reduce(
        (sum, line) => sum + dollarsToCents(line.unitPrice) * line.quantity,
        0,
      );
      const email = args.customerEmail.trim().toLowerCase();
      const pending: PendingOrderRecord = {
        id: `po_${randomUUID()}`,
        customerEmail: email,
        lines,
        subtotal: centsToAmount(subtotalCents),
        currency: 'USD',
        summaryHash: sha256(canonicalJson({ customerEmail: email, lines, subtotalCents })),
        status: 'AWAITING_CONFIRMATION',
        createdAt: new Date().toISOString(),
        shownToUserAt: null,
      };
      ctx.session.pendingOrder = pending;
      ctx.session.customerEmail = email;
      rememberCents(ctx.session, subtotalCents);
      for (const line of lines) rememberCents(ctx.session, dollarsToCents(line.unitPrice));
      return {
        status: 'OK',
        products: [],
        model: {
          pendingOrderId: pending.id,
          customerEmail: pending.customerEmail,
          lines: pending.lines,
          subtotal: pending.subtotal,
          currency: pending.currency,
          status: pending.status,
        },
      };
    },
  };
}

function placeTool(gate: ConfirmationGate): ToolDefinition {
  return {
    name: 'placeOrder',
    description:
      'Place the pending order. Only call this after the shopper explicitly confirms in a later message. Pass the pendingOrderId from prepareOrder.',
    input: PlaceOrderInput,
    async execute(input, ctx) {
      const args = PlaceOrderInput.parse(input);
      const decision = gate.check(ctx.session, {
        pendingOrderId: args.pendingOrderId,
        userMessage: ctx.userMessage,
        confirmedByAction: ctx.confirmedByAction,
        turnStartedAt: ctx.turnStartedAt,
      });
      if (!decision.ok || !ctx.session.pendingOrder) {
        return { status: 'BLOCKED', products: [], model: { error: 'CONFIRMATION_REQUIRED' } };
      }
      const pending = ctx.session.pendingOrder;
      const result = await ctx.api.placeOrder(
        {
          customerEmail: pending.customerEmail,
          lines: pending.lines.map((line) => ({ productId: line.productId, quantity: line.quantity })),
          source: 'ASSISTANT',
          expectedSubtotalCents: dollarsToCents(pending.subtotal),
        },
        pending.id,
      );
      if (!result.ok) return { model: { error: result.problem }, products: [], status: 'ERROR' };
      const summary = toSummary(result.data);
      pending.status = 'PLACED';
      ctx.session.placedThisTurn = summary;
      rememberCents(ctx.session, result.data.subtotalCents);
      return {
        status: 'OK',
        products: [],
        model: { orderNumber: summary.orderNumber, status: summary.status, itemCount: summary.itemCount },
      };
    },
  };
}

function orderTool(): ToolDefinition {
  return {
    name: 'getOrder',
    description: 'Look up one order by its number and the shopper email.',
    input: GetOrderInput,
    async execute(input, ctx) {
      const args = GetOrderInput.parse(input);
      const result = await ctx.api.order(args.orderNumber, args.customerEmail);
      if (!result.ok) return { model: { error: result.problem }, products: [], status: 'ERROR' };
      ctx.session.customerEmail = args.customerEmail.trim().toLowerCase();
      return { status: 'OK', products: [], model: toSummary(result.data) };
    },
  };
}

function listTool(): ToolDefinition {
  return {
    name: 'listMyOrders',
    description: 'List orders for a shopper email.',
    input: ListOrdersInput,
    async execute(input, ctx) {
      const args = ListOrdersInput.parse(input);
      const result = await ctx.api.listOrders(args.customerEmail);
      if (!result.ok) return { model: { error: result.problem }, products: [], status: 'ERROR' };
      ctx.session.customerEmail = args.customerEmail.trim().toLowerCase();
      return {
        status: 'OK',
        products: [],
        model: {
          orders: result.data.items.map((order) => ({
            orderNumber: order.orderNumber,
            status: order.status,
            itemCount: order.itemCount,
            subtotal: order.subtotal,
          })),
        },
      };
    },
  };
}

function compactProduct(product: Product | ProductCard): {
  id: string;
  name: string;
  price: number;
  currency: string;
  stockLevel: number;
} {
  return {
    id: product.id,
    name: product.name,
    price: product.price,
    currency: product.currency,
    stockLevel: product.stockLevel,
  };
}

function toSummary(order: Order): OrderSummary {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    subtotal: order.subtotal,
    currency: order.currency,
    itemCount: order.itemCount,
    placedAt: order.placedAt,
    source: order.source,
    lineNames: order.lines.slice(0, 3).map((line) => line.name),
  };
}

function parameters(schema: z.ZodType): Record<string, unknown> {
  const generated: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(z.toJSONSchema(schema))) {
    if (key === '$schema' || key === '~standard') continue;
    generated[key] = value;
  }
  return generated;
}

function parseArgs(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return {};
  }
}

function done(
  name: string,
  args: unknown,
  status: ToolTrace['status'],
  started: number,
  model: unknown,
  products: ProductCard[],
): ToolRun {
  return {
    trace: {
      name,
      args: args && typeof args === 'object' && !Array.isArray(args) ? (args as Record<string, unknown>) : {},
      status,
      durationMs: Date.now() - started,
    },
    model,
    products,
  };
}
