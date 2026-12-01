import { z } from 'zod';
import { Category, ProductCard } from './product';

export const SearchMode = z.enum(['HYBRID', 'SEMANTIC', 'KEYWORD']);
export const ServedMode = z.enum(['HYBRID', 'SEMANTIC', 'KEYWORD', 'KEYWORD_FALLBACK']);
export const FallbackReason = z.enum([
  'EMBEDDINGS_NOT_CONFIGURED',
  'EMBEDDING_TIMEOUT',
  'EMBEDDING_ERROR',
  'CIRCUIT_OPEN',
]);

export const SearchFilters = z.object({
  category: Category.optional(),
  minPrice: z.number().min(0).optional(),
  maxPrice: z.number().min(0).optional(),
  inStockOnly: z.boolean().default(false),
});

export const SemanticSearchRequest = z.object({
  query: z.string().trim().min(1).max(200),
  limit: z.number().int().min(1).max(50).default(10),
  mode: SearchMode.default('HYBRID'),
  filters: SearchFilters.default({ inStockOnly: false }),
  interpret: z.boolean().default(true),
  sessionId: z.string().max(64).optional(),
});

export const Interpretation = z.object({
  rewrittenQuery: z.string().nullable(),
  filters: z.object({
    minPrice: z.number().nullable(),
    maxPrice: z.number().nullable(),
    category: Category.nullable(),
  }),
  boosts: z.object({ categories: z.array(Category), tags: z.array(z.string()) }),
  source: z.enum(['LLM', 'CACHE']),
});

export const SearchResult = z.object({
  productId: z.string(),
  rank: z.number().int(),
  score: z.number(),
  name: z.string(),
  product: ProductCard,
  match: z.object({
    semantic: z.object({ similarity: z.number(), rank: z.number().int() }).nullable(),
    keyword: z
      .object({ score: z.number(), rank: z.number().int(), matchedTerms: z.array(z.string()) })
      .nullable(),
    boosts: z.array(z.string()),
  }),
});

export const SemanticSearchResponse = z.object({
  query: z.string(),
  searchMode: ServedMode,
  fallbackReason: FallbackReason.nullable(),
  interpretation: Interpretation.nullable(),
  results: z.array(SearchResult),
  tookMs: z.number().int(),
});

export const CompareResponse = z.object({
  keyword: z.array(ProductCard),
  semantic: SemanticSearchResponse,
  hybrid: SemanticSearchResponse,
});

export type SemanticSearchRequest = z.infer<typeof SemanticSearchRequest>;
export type SemanticSearchResponse = z.infer<typeof SemanticSearchResponse>;
export type SearchResult = z.infer<typeof SearchResult>;
export type CompareResponse = z.infer<typeof CompareResponse>;
export type SearchMode = z.infer<typeof SearchMode>;
export type ServedMode = z.infer<typeof ServedMode>;
export type FallbackReason = z.infer<typeof FallbackReason>;
export type Interpretation = z.infer<typeof Interpretation>;
export type SearchFilters = z.infer<typeof SearchFilters>;
