import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'http';
import type { ChatCompletionMessage, ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import request from 'supertest';
import type { Order, Product, SemanticSearchResponse } from '@shopstream/contracts';
import type { LlmGateway } from '../../infrastructure/ai/llm/llm.gateway';
import type { AssistantSession } from './session.types';
import { emptySession } from './session.types';
import type { StorefrontPort } from './storefront.port';

const shorts: Product = {
  id: 'PRD-004',
  sku: 'SKU-APP-002',
  name: 'Running Shorts — Navy',
  shortDescription: 'Lightweight training shorts',
  description: 'Breathable running shorts.',
  category: 'APPAREL',
  price: 39.99,
  priceCents: 3999,
  currency: 'USD',
  stockLevel: 55,
  status: 'ACTIVE',
  imageUrl: null,
  tags: ['running', 'gift'],
  attributes: {},
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

function scriptedReply(content: string): ChatCompletionMessage {
  return { role: 'assistant', content, refusal: null };
}

function scriptedTool(name: string, args: unknown): ChatCompletionMessage {
  return {
    role: 'assistant',
    content: null,
    refusal: null,
    tool_calls: [
      {
        id: `call_${name}`,
        type: 'function',
        function: { name, arguments: JSON.stringify(args) },
      },
    ],
  };
}

class ScriptedLlm implements LlmGateway {
  isAvailable(): boolean {
    return true;
  }

  completeJson(): Promise<never> {
    return Promise.reject(new Error('query understanding is not used by this script'));
  }

  chatWithTools(args: { messages: ChatCompletionMessageParam[] }): Promise<ChatCompletionMessage> {
    const last = args.messages[args.messages.length - 1];
    if (last?.role === 'tool' || last?.role === 'assistant')
      return Promise.resolve(scriptedReply('See the card.'));
    const user = [...args.messages].reverse().find((message) => message.role === 'user');
    const text = typeof user?.content === 'string' ? user.content : '';
    if (/is placed/i.test(text)) return Promise.resolve(scriptedReply('Your order is placed.'));
    if (/^yes\b/i.test(text)) {
      const id = JSON.stringify(args.messages).match(/po_[0-9a-f-]{36}/i)?.[0];
      if (!id) return Promise.resolve(scriptedReply('I need an order to confirm.'));
      return Promise.resolve(scriptedTool('placeOrder', { pendingOrderId: id }));
    }
    if (/shorts|ana@example\.com/i.test(text)) {
      return Promise.resolve(
        scriptedTool('prepareOrder', {
          customerEmail: 'ana@example.com',
          lines: [{ productId: 'PRD-004', quantity: 1 }],
        }),
      );
    }
    return Promise.resolve(
      scriptedTool('searchProducts', { query: 'running shorts', category: null, maxPrice: 60, limit: 5 }),
    );
  }
}

class MemorySessions {
  private readonly rows = new Map<string, AssistantSession>();

  load(id: string): Promise<AssistantSession | null> {
    const found = this.rows.get(id);
    if (!found) return Promise.resolve(null);
    return Promise.resolve({
      ...found,
      publicMessages: found.publicMessages.map((message) => ({ ...message })),
      llmMessages: JSON.parse(JSON.stringify(found.llmMessages)) as ChatCompletionMessageParam[],
      seen: new Map(found.seen),
      priceCents: new Set(found.priceCents),
      pendingOrder: found.pendingOrder
        ? { ...found.pendingOrder, lines: found.pendingOrder.lines.map((line) => ({ ...line })) }
        : null,
      placedThisTurn: null,
    });
  }

  save(session: AssistantSession): Promise<void> {
    this.rows.set(session.id, {
      ...emptySession(session.id),
      ...session,
      publicMessages: session.publicMessages.map((message) => ({ ...message })),
      llmMessages: JSON.parse(JSON.stringify(session.llmMessages)) as ChatCompletionMessageParam[],
      seen: new Map(session.seen),
      priceCents: new Set(session.priceCents),
      pendingOrder: session.pendingOrder
        ? { ...session.pendingOrder, lines: session.pendingOrder.lines.map((line) => ({ ...line })) }
        : null,
      placedThisTurn: null,
    });
    return Promise.resolve();
  }
}

function storefront(): StorefrontPort {
  const search: SemanticSearchResponse = {
    query: 'running shorts',
    searchMode: 'KEYWORD_FALLBACK',
    fallbackReason: 'EMBEDDINGS_NOT_CONFIGURED',
    interpretation: null,
    tookMs: 4,
    results: [
      {
        productId: shorts.id,
        rank: 1,
        score: 1,
        name: shorts.name,
        product: shorts,
        match: { semantic: null, keyword: { score: 1, rank: 1, matchedTerms: ['running'] }, boosts: [] },
      },
    ],
  };
  return {
    search: () => Promise.resolve({ ok: true, data: search }),
    product: (id) =>
      id === shorts.id
        ? Promise.resolve({ ok: true, data: shorts })
        : Promise.resolve({ ok: false, problem: { code: 'PRODUCT_NOT_FOUND', detail: 'Missing product.' } }),
    related: () => Promise.resolve({ ok: true, data: { productId: shorts.id } }),
    placeOrder: (body) => Promise.resolve({ ok: true, data: placedOrder(body.customerEmail) }),
    order: () =>
      Promise.resolve({ ok: false, problem: { code: 'ORDER_NOT_FOUND', detail: 'Missing order.' } }),
    listOrders: () =>
      Promise.resolve({ ok: true, data: { items: [], page: 1, pageSize: 20, total: 0, totalPages: 0 } }),
  };
}

function placedOrder(email: string): Order {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    orderNumber: 'SS-261201-TEST1',
    customerEmail: email,
    status: 'PLACED',
    source: 'ASSISTANT',
    currency: 'USD',
    subtotal: 39.99,
    subtotalCents: 3999,
    itemCount: 1,
    lines: [
      {
        lineNo: 1,
        productId: shorts.id,
        sku: shorts.sku,
        name: shorts.name,
        imageUrl: null,
        unitPrice: 39.99,
        unitPriceCents: 3999,
        quantity: 1,
        lineTotal: 39.99,
        lineTotalCents: 3999,
        currentProduct: null,
      },
    ],
    placedAt: '2026-12-01T12:00:00.000Z',
    cancelledAt: null,
    cancelReason: null,
  };
}

describe('POST /api/assistant/chat', () => {
  let app: INestApplication;
  let http: Server;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL =
      process.env.DATABASE_URL ?? 'postgres://shopstream:shopstream@127.0.0.1:5432/shopstream';
    process.env.ADMIN_TOKEN = process.env.ADMIN_TOKEN ?? 'test-admin-token';
    process.env.OPENAI_API_KEY = '';
    process.env.INDEX_ON_STARTUP = 'false';
    const { AssistantModule } = await import('./assistant.module');
    const { LLM_GATEWAY } = await import('../../infrastructure/ai/llm/llm.gateway');
    const { SessionStore } = await import('./session.store');
    const { STOREFRONT } = await import('./storefront.port');
    const { ZodValidationPipe } = await import('nestjs-zod');
    const moduleRef = await Test.createTestingModule({ imports: [AssistantModule] })
      .overrideProvider(LLM_GATEWAY)
      .useValue(new ScriptedLlm())
      .overrideProvider(SessionStore)
      .useValue(new MemorySessions())
      .overrideProvider(STOREFRONT)
      .useValue(storefront())
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ZodValidationPipe());
    await app.init();
    http = app.getHttpServer() as Server;
  });

  afterAll(async () => {
    await app.close();
  });

  it('searches, drafts, then places across three turns', async () => {
    const sessionId = '6f0c1c2e-7b1a-4f0a-9c3d-2a6b8e4d1c70';
    const turns = [
      'I need a gift for a runner under $60',
      'add the running shorts, my email is ana@example.com',
      'yes, place it',
    ];
    const bodies: {
      reply: string;
      toolCalls: { name: string }[];
      suggestedProducts: { id: string }[];
      pendingOrder: { id: string } | null;
      placedOrder: { orderNumber: string } | null;
    }[] = [];
    for (const message of turns) {
      const response = await request(http).post('/api/assistant/chat').send({ sessionId, message });
      expect(response.status).toBe(200);
      bodies.push(readChat(response.body));
    }
    expect(bodies[0]?.toolCalls.map((call) => call.name)).toContain('searchProducts');
    expect(bodies[0]?.suggestedProducts.map((product) => product.id)).toContain('PRD-004');
    expect(bodies[1]?.toolCalls.map((call) => call.name)).toContain('prepareOrder');
    expect(bodies[1]?.pendingOrder?.id).toMatch(/^po_/);
    expect(bodies[2]?.toolCalls.map((call) => call.name)).toContain('placeOrder');
    expect(bodies[2]?.placedOrder?.orderNumber).toBe('SS-261201-TEST1');

    const history = await request(http).get(`/api/assistant/sessions/${sessionId}`);
    expect(history.status).toBe(200);
    expect(messageCount(history.body)).toBeGreaterThanOrEqual(6);
  });
});

function readChat(value: unknown): {
  reply: string;
  toolCalls: { name: string }[];
  suggestedProducts: { id: string }[];
  pendingOrder: { id: string } | null;
  placedOrder: { orderNumber: string } | null;
} {
  const body = record(value);
  return {
    reply: typeof body.reply === 'string' ? body.reply : '',
    toolCalls: arrayOf(body.toolCalls).flatMap((item) => {
      const name = record(item).name;
      return typeof name === 'string' ? [{ name }] : [];
    }),
    suggestedProducts: arrayOf(body.suggestedProducts).flatMap((item) => {
      const id = record(item).id;
      return typeof id === 'string' ? [{ id }] : [];
    }),
    pendingOrder: idOf(body.pendingOrder),
    placedOrder: orderOf(body.placedOrder),
  };
}

function messageCount(value: unknown): number {
  const messages = record(value).messages;
  return Array.isArray(messages) ? messages.length : 0;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object') return {};
  return value as Record<string, unknown>;
}

function arrayOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function idOf(value: unknown): { id: string } | null {
  const id = record(value).id;
  return typeof id === 'string' ? { id } : null;
}

function orderOf(value: unknown): { orderNumber: string } | null {
  const orderNumber = record(value).orderNumber;
  return typeof orderNumber === 'string' ? { orderNumber } : null;
}
