import { z } from 'zod';

export const AdminReindexRequest = z.object({
  full: z.boolean().optional(),
});

export const ReindexResult = z.object({
  embedded: z.number().int(),
  skipped: z.number().int(),
});

export const ComplementGenerateResult = z.object({
  generated: z.number().int(),
  skipped: z.number().int(),
});

export type AdminReindexRequest = z.infer<typeof AdminReindexRequest>;
export type ReindexResult = z.infer<typeof ReindexResult>;
export type ComplementGenerateResult = z.infer<typeof ComplementGenerateResult>;
