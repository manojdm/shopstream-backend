import { Injectable } from '@nestjs/common';
import OpenAI from 'openai';
import type {
  ChatCompletionMessage,
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from 'openai/resources/chat/completions';
import { z } from 'zod';
import { CircuitBreaker, CircuitOpenError } from '../../../common/circuit-breaker';
import { ServiceUnavailableError } from '../../../common/errors/domain-error';
import { LLM_MODEL } from '../../../config/constants';
import { env } from '../../../config/env';
import type { LlmGateway } from './llm.gateway';

@Injectable()
export class OpenAiLlmGateway implements LlmGateway {
  private readonly client: OpenAI | null;
  private readonly breaker = new CircuitBreaker();

  constructor() {
    this.client = env.OPENAI_API_KEY ? new OpenAI({ apiKey: env.OPENAI_API_KEY, maxRetries: 0 }) : null;
  }

  isAvailable(): boolean {
    return this.client !== null && this.breaker.current() !== 'OPEN';
  }

  async completeJson<T>(args: {
    system: string;
    user: string;
    schema: z.ZodType<T>;
    schemaName: string;
    timeoutMs: number;
  }): Promise<T> {
    const content = await this.complete(args.timeoutMs, {
      model: LLM_MODEL,
      temperature: 0,
      response_format: {
        type: 'json_schema',
        json_schema: { name: args.schemaName, strict: true, schema: openAiSchema(args.schema) },
      },
      messages: [
        { role: 'system', content: args.system },
        { role: 'user', content: args.user },
      ],
    });
    return args.schema.parse(JSON.parse(content));
  }

  async chatWithTools(args: {
    messages: ChatCompletionMessageParam[];
    tools: ChatCompletionTool[];
    timeoutMs: number;
  }): Promise<ChatCompletionMessage> {
    const message = await this.completeMessage(args.timeoutMs, {
      model: LLM_MODEL,
      temperature: 0.3,
      messages: args.messages,
      tools: args.tools,
      tool_choice: 'auto',
      parallel_tool_calls: true,
    });
    return message;
  }

  private async complete(
    timeoutMs: number,
    body: Omit<OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming, 'model'> & { model: string },
  ): Promise<string> {
    const message = await this.completeMessage(timeoutMs, body);
    if (typeof message.content !== 'string' || message.content.length === 0) {
      throw new Error('language model response was empty');
    }
    return message.content;
  }

  private async completeMessage(
    timeoutMs: number,
    body: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming,
  ): Promise<ChatCompletionMessage> {
    const client = this.client;
    if (!client) {
      throw new ServiceUnavailableError('ASSISTANT_UNAVAILABLE', 'The assistant is not configured.');
    }
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const response = await this.breaker.execute(() =>
        client.chat.completions.create(body, { signal, maxRetries: 0, timeout: timeoutMs }),
      );
      const message = response.choices[0]?.message;
      if (!message) throw new Error('language model response was empty');
      return message;
    } catch (error) {
      if (error instanceof CircuitOpenError) {
        throw new ServiceUnavailableError(
          'ASSISTANT_UNAVAILABLE',
          'The assistant is temporarily unavailable.',
        );
      }
      throw error;
    }
  }
}

/** Strict JSON-schema mode rejects `$schema` and Zod's extra `~standard` payload. */
function openAiSchema(schema: z.ZodType): Record<string, unknown> {
  const generated: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(z.toJSONSchema(schema))) {
    if (key === '$schema' || key === '~standard') continue;
    generated[key] = value;
  }
  return generated;
}
