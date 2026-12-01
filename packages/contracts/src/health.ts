import { z } from 'zod';

export const HealthReport = z.object({
  status: z.enum(['ok', 'error']),
  db: z.enum(['up', 'down']),
  capabilities: z.object({
    semanticSearch: z.boolean(),
    queryUnderstanding: z.boolean(),
    assistant: z.boolean(),
  }),
  embedding: z.object({
    provider: z.literal('openai'),
    modelKey: z.string(),
    circuit: z.enum(['CLOSED', 'OPEN', 'HALF_OPEN']),
    coverage: z.object({
      indexed: z.number().int(),
      total: z.number().int(),
    }),
  }),
  indexing: z.object({
    state: z.enum(['IDLE', 'RUNNING']),
    done: z.number().int(),
    total: z.number().int(),
  }),
});

export type HealthReport = z.infer<typeof HealthReport>;
