import { z } from 'zod';
import { Category } from './product';

export const RelatedType = z.enum(['SIMILAR', 'COMPLEMENT']);
export const RelatedSource = z.enum(['VECTOR', 'CATEGORY', 'RULE', 'LLM', 'CO_PURCHASE']);

export const RelatedQuery = z.object({
  type: RelatedType.optional(),
  limit: z.coerce.number().int().min(3).max(6).default(6),
});

export const RelatedItem = z.object({
  productId: z.string(),
  name: z.string(),
  price: z.number(),
  currency: z.string(),
  imageUrl: z.string().nullable(),
  category: Category,
  stockLevel: z.number().int(),
  shortDescription: z.string(),
  reason: z.string(),
  source: RelatedSource,
  score: z.number(),
});

export const RelatedResponse = z.object({
  productId: z.string(),
  similar: z.array(RelatedItem).optional(),
  complement: z.array(RelatedItem).optional(),
});

export type RelatedType = z.infer<typeof RelatedType>;
export type RelatedItem = z.infer<typeof RelatedItem>;
export type RelatedResponse = z.infer<typeof RelatedResponse>;
export type RelatedSource = z.infer<typeof RelatedSource>;
export type RelatedQuery = z.infer<typeof RelatedQuery>;
