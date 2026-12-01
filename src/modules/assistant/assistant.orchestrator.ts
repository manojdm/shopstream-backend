import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ChatCompletionMessage, ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import type { ChatRequest, ChatResponse, ProductCard, ToolCallTrace } from '@shopstream/contracts';
import { ServiceUnavailableError, NotFoundError } from '../../common/errors/domain-error';
import { ASSISTANT } from '../../config/constants';
import { LLM_GATEWAY, type LlmGateway } from '../../infrastructure/ai/llm/llm.gateway';
import { GroundingValidator, safeReply } from './grounding.validator';
import { isExplicitConfirmation } from './confirmation.gate';
import { SessionStore, trimPublic } from './session.store';
import { ASSISTANT_SYSTEM_PROMPT } from './system.prompt';
import { STOREFRONT, type StorefrontPort } from './storefront.port';
import { emptySession, rememberProduct, toPublicPending, type AssistantSession } from './session.types';
import { ToolRegistry, type ToolCallInput } from './assistant.tools';

const DEGRADED_REPLY = "I'm having trouble right now — here are search results for your message";

@Injectable()
export class AssistantOrchestrator {
  private readonly logger = new Logger(AssistantOrchestrator.name);
  private readonly grounding = new GroundingValidator();

  constructor(
    @Inject(LLM_GATEWAY) private readonly llm: LlmGateway,
    @Inject(STOREFRONT) private readonly api: StorefrontPort,
    private readonly sessions: SessionStore,
    private readonly tools: ToolRegistry,
  ) {}

  async chat(request: ChatRequest): Promise<ChatResponse> {
    const turnStartedAt = new Date();
    const session = (await this.sessions.load(request.sessionId)) ?? emptySession(request.sessionId);
    rememberEmail(session, request.customerEmail);
    rememberEmail(session, emailIn(request.message));

    if (request.action?.type === 'CANCEL_PENDING') {
      return this.cancel(session, request.action.pendingOrderId);
    }
    if (request.action?.type === 'CONFIRM_ORDER') {
      return this.confirm(session, request, turnStartedAt);
    }
    if (!request.message.trim()) {
      return this.finish(session, 'Tell me what you need and I can find it.', [], [], false);
    }
    if (!this.llm.isAvailable()) {
      throw new ServiceUnavailableError('ASSISTANT_UNAVAILABLE', 'The assistant is not configured.');
    }

    const at = turnStartedAt.toISOString();
    session.publicMessages.push({ role: 'user', content: request.message, at });
    session.llmMessages.push({ role: 'user', content: request.message });
    try {
      return await this.loop(session, request.message, turnStartedAt);
    } catch (error) {
      this.logger.warn({ err: error, sessionId: session.id }, 'assistant turn failed');
      return this.degraded(session, request.message);
    }
  }

  async history(id: string): Promise<{
    sessionId: string;
    messages: AssistantSession['publicMessages'];
    pendingOrder: ChatResponse['pendingOrder'];
  }> {
    const session = await this.sessions.load(id);
    if (!session) throw new NotFoundError('SESSION_NOT_FOUND', 'That chat session does not exist.');
    return {
      sessionId: session.id,
      messages: session.publicMessages,
      pendingOrder: toPublicPending(session.pendingOrder),
    };
  }

  private async loop(
    session: AssistantSession,
    userMessage: string,
    turnStartedAt: Date,
  ): Promise<ChatResponse> {
    const trace: ToolCallTrace[] = [];
    const products: ProductCard[] = [];
    for (let iteration = 0; iteration < ASSISTANT.maxToolIterations; iteration += 1) {
      const message = await this.llm.chatWithTools({
        messages: withSystem(session.llmMessages),
        tools: this.tools.schemas(),
        timeoutMs: 15_000,
      });
      const calls = readToolCalls(message);
      if (calls.length > 0) session.llmMessages.push(assistantParam(message));
      if (calls.length === 0) {
        return this.finish(session, textOf(message), trace, products, false, userMessage, turnStartedAt);
      }
      for (const call of calls) {
        const result = await this.tools.run(call, {
          api: this.api,
          session,
          turnStartedAt,
          userMessage,
          confirmedByAction: false,
        });
        trace.push(result.trace);
        products.push(...result.products);
        session.llmMessages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify(result.model),
        });
      }
      session.llmMessages = trimLlm(session.llmMessages);
    }
    return this.finish(
      session,
      "Let's narrow this down — what matters most to you?",
      trace,
      products,
      false,
      userMessage,
      turnStartedAt,
    );
  }

  private async confirm(
    session: AssistantSession,
    request: ChatRequest,
    turnStartedAt: Date,
  ): Promise<ChatResponse> {
    const pendingId = request.action?.pendingOrderId ?? '';
    const spoken = request.message.trim() || 'Confirm order';
    session.publicMessages.push({ role: 'user', content: spoken, at: turnStartedAt.toISOString() });
    session.llmMessages.push({ role: 'user', content: spoken });
    const call: ToolCallInput = {
      id: 'confirm-action',
      name: 'placeOrder',
      arguments: JSON.stringify({ pendingOrderId: pendingId }),
    };
    const result = await this.tools.run(call, {
      api: this.api,
      session,
      turnStartedAt,
      userMessage: spoken,
      confirmedByAction: true,
    });
    let reply =
      result.trace.status === 'OK' && session.placedThisTurn
        ? `Done. Order ${session.placedThisTurn.orderNumber} is placed.`
        : 'I still need a confirmation of the order summary before I can place it.';
    if (result.trace.status === 'OK') reply = await this.confirmationLine(session, reply);
    return this.finish(session, reply, [result.trace], result.products, false);
  }

  private async confirmationLine(session: AssistantSession, fallback: string): Promise<string> {
    if (!this.llm.isAvailable() || !session.placedThisTurn) return fallback;
    try {
      const message = await this.llm.chatWithTools({
        messages: [
          { role: 'system', content: ASSISTANT_SYSTEM_PROMPT },
          {
            role: 'user',
            content: `The shopper confirmed and order ${session.placedThisTurn.orderNumber} is placed. Reply in one short sentence. Do not state a price.`,
          },
        ],
        tools: this.tools.schemas(),
        timeoutMs: 15_000,
      });
      const text = textOf(message).trim();
      if (!text || (message.tool_calls && message.tool_calls.length > 0)) return fallback;
      return text;
    } catch (error) {
      this.logger.warn({ err: error, sessionId: session.id }, 'confirmation message failed');
      return fallback;
    }
  }

  private async cancel(session: AssistantSession, pendingOrderId: string): Promise<ChatResponse> {
    if (
      session.pendingOrder &&
      session.pendingOrder.id === pendingOrderId &&
      session.pendingOrder.status === 'AWAITING_CONFIRMATION'
    ) {
      session.pendingOrder = { ...session.pendingOrder, status: 'CANCELLED' };
    }
    return this.finish(session, 'I cancelled that draft. Tell me what you want instead.', [], [], false);
  }

  private async degraded(session: AssistantSession, message: string): Promise<ChatResponse> {
    const products: ProductCard[] = [];
    const search = await this.api.search({
      query: message.slice(0, 200),
      limit: 8,
      mode: 'HYBRID',
      filters: { inStockOnly: false },
      interpret: true,
    });
    if (search.ok) {
      for (const row of search.data.results) {
        rememberProduct(session, row.product);
        products.push(row.product);
      }
    } else {
      this.logger.warn({ sessionId: session.id, problem: search.problem }, 'degraded search failed');
    }
    return this.finish(session, DEGRADED_REPLY, [], products, true);
  }

  private async finish(
    session: AssistantSession,
    reply: string,
    trace: ToolCallTrace[],
    products: ProductCard[],
    degraded: boolean,
    userMessage = '',
    turnStartedAt?: Date,
  ): Promise<ChatResponse> {
    if (
      turnStartedAt &&
      userMessage &&
      !trace.some((call) => call.name === 'placeOrder' && call.status === 'OK')
    ) {
      await this.placeIfConfirmed(session, userMessage, turnStartedAt, trace, products);
    }
    let text = reply;
    if (session.placedThisTurn && !text.includes(session.placedThisTurn.orderNumber)) {
      text = `Done. Order ${session.placedThisTurn.orderNumber} is placed.`;
    }
    const grounded = this.ground(text, session);
    if (
      session.pendingOrder &&
      session.pendingOrder.status === 'AWAITING_CONFIRMATION' &&
      !session.pendingOrder.shownToUserAt
    ) {
      session.pendingOrder = { ...session.pendingOrder, shownToUserAt: new Date().toISOString() };
    }
    session.publicMessages = trimPublic([
      ...session.publicMessages,
      { role: 'assistant', content: grounded, at: new Date().toISOString() },
    ]);
    session.llmMessages = trimLlm([...session.llmMessages, { role: 'assistant', content: grounded }]);
    await this.sessions.save(session);
    const unique = dedupe(products);
    return {
      sessionId: session.id,
      reply: grounded,
      toolCalls: trace,
      suggestedProducts: unique,
      pendingOrder: toPublicPending(session.pendingOrder),
      placedOrder: session.placedThisTurn,
      degraded,
    };
  }

  private async placeIfConfirmed(
    session: AssistantSession,
    userMessage: string,
    turnStartedAt: Date,
    trace: ToolCallTrace[],
    products: ProductCard[],
  ): Promise<void> {
    const pending = session.pendingOrder;
    if (!pending || !isExplicitConfirmation(userMessage)) return;
    const call: ToolCallInput = {
      id: 'confirm-message',
      name: 'placeOrder',
      arguments: JSON.stringify({ pendingOrderId: pending.id }),
    };
    const result = await this.tools.run(call, {
      api: this.api,
      session,
      turnStartedAt,
      userMessage,
      confirmedByAction: false,
    });
    trace.push(result.trace);
    products.push(...result.products);
    session.llmMessages.push({
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id: call.id,
          type: 'function',
          function: { name: 'placeOrder', arguments: call.arguments },
        },
      ],
    });
    session.llmMessages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result.model) });
  }

  private ground(reply: string, session: AssistantSession): string {
    const ids = new Set(session.seen.keys());
    if (this.grounding.validate(reply, ids, session.priceCents)) return reply;
    this.logger.warn({ sessionId: session.id }, 'assistant reply failed grounding');
    return safeReply([...session.seen.values()], session.pendingOrder);
  }
}

function withSystem(messages: ChatCompletionMessageParam[]): ChatCompletionMessageParam[] {
  return [{ role: 'system', content: ASSISTANT_SYSTEM_PROMPT }, ...messages];
}

function textOf(message: ChatCompletionMessage): string {
  return typeof message.content === 'string' ? message.content : '';
}

function assistantParam(message: ChatCompletionMessage): ChatCompletionMessageParam {
  if (message.tool_calls && message.tool_calls.length > 0) {
    return { role: 'assistant', content: message.content, tool_calls: message.tool_calls };
  }
  return { role: 'assistant', content: textOf(message) };
}

function readToolCalls(message: ChatCompletionMessage): ToolCallInput[] {
  const calls = message.tool_calls ?? [];
  const parsed: ToolCallInput[] = [];
  for (const call of calls) {
    if (call.type !== 'function') continue;
    parsed.push({ id: call.id, name: call.function.name, arguments: call.function.arguments });
  }
  return parsed;
}

function trimLlm(messages: ChatCompletionMessageParam[]): ChatCompletionMessageParam[] {
  const userIndexes: number[] = [];
  messages.forEach((message, index) => {
    if (message.role === 'user') userIndexes.push(index);
  });
  if (userIndexes.length <= ASSISTANT.historyTurns) return messages;
  const start = userIndexes[userIndexes.length - ASSISTANT.historyTurns] ?? 0;
  return messages.slice(start);
}

function dedupe(products: ProductCard[]): ProductCard[] {
  const seen = new Set<string>();
  const unique: ProductCard[] = [];
  for (const product of products) {
    if (seen.has(product.id)) continue;
    seen.add(product.id);
    unique.push(product);
  }
  return unique.slice(0, 8);
}

function rememberEmail(session: AssistantSession, email: string | undefined): void {
  if (!email) return;
  session.customerEmail = email.trim().toLowerCase();
}

function emailIn(message: string): string | undefined {
  const found = message.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return found?.[0];
}
