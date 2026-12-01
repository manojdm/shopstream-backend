import type {
  ChatCompletionMessage,
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from 'openai/resources/chat/completions';
import type { z } from 'zod';

export const LLM_GATEWAY = Symbol('LLM_GATEWAY');

export interface LlmGateway {
  isAvailable(): boolean;
  completeJson<T>(args: {
    system: string;
    user: string;
    schema: z.ZodType<T>;
    schemaName: string;
    timeoutMs: number;
  }): Promise<T>;
  chatWithTools(args: {
    messages: ChatCompletionMessageParam[];
    tools: ChatCompletionTool[];
    timeoutMs: number;
  }): Promise<ChatCompletionMessage>;
}
