import { Category as CategorySchema, type Category } from '@shopstream/contracts';
import { z } from 'zod';
import { normalizeQuery } from './query-normalizer';

export const UnderstandingSchema = z.object({
  rewrittenQuery: z.string().nullable(),
  hardFilters: z.object({
    minPrice: z.number().nullable(),
    maxPrice: z.number().nullable(),
    category: CategorySchema.nullable(),
  }),
  softBoosts: z.object({
    categories: z.array(CategorySchema),
    tags: z.array(z.string()),
  }),
  isNavigational: z.boolean(),
});

export type RawUnderstanding = z.infer<typeof UnderstandingSchema>;

export interface AcceptedUnderstanding {
  rewrittenQuery: string | null;
  filters: { minPrice: number | null; maxPrice: number | null; category: Category | null };
  boosts: { categories: Category[]; tags: string[] };
}

const PRICE_MENTION = /\d|\$|dollar|bucks/i;

export function acceptUnderstanding(
  rawQuery: string,
  parsed: RawUnderstanding,
  knownTags: ReadonlySet<string>,
): AcceptedUnderstanding {
  const priceAllowed = PRICE_MENTION.test(rawQuery);
  const rewritten = normalizeQuery(parsed.rewrittenQuery ?? '').display;
  const sameAsQuery = normalizeQuery(rawQuery).folded === normalizeQuery(rewritten).folded;
  return {
    rewrittenQuery: parsed.isNavigational || rewritten.length === 0 || sameAsQuery ? null : rewritten,
    filters: {
      minPrice: priceAllowed ? finitePrice(parsed.hardFilters.minPrice) : null,
      maxPrice: priceAllowed ? finitePrice(parsed.hardFilters.maxPrice) : null,
      category: parsed.hardFilters.category,
    },
    boosts: {
      categories: [...new Set(parsed.softBoosts.categories)],
      tags: [...new Set(parsed.softBoosts.tags.filter((tag) => knownTags.has(tag)))],
    },
  };
}

function finitePrice(value: number | null): number | null {
  if (value === null || !Number.isFinite(value) || value < 0) return null;
  return value;
}
