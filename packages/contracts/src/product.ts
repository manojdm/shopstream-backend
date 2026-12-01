import { z } from 'zod';
import { pageOf, PageQuery } from './common';

export const Category = z.enum(['ELECTRONICS', 'APPAREL', 'HOME']);
export const ProductStatus = z.enum(['ACTIVE', 'OUT_OF_STOCK', 'ARCHIVED']);

export const ProductCard = z.object({
  id: z.string(),
  sku: z.string(),
  name: z.string(),
  shortDescription: z.string(),
  category: Category,
  price: z.number(),
  priceCents: z.number().int(),
  currency: z.string().length(3),
  stockLevel: z.number().int(),
  status: ProductStatus,
  imageUrl: z.string().nullable(),
  tags: z.array(z.string()),
});

export const Product = ProductCard.extend({
  description: z.string(),
  attributes: z.record(z.string(), z.union([z.string(), z.number()])),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const ProductListQuery = PageQuery.extend({
  category: Category.optional(),
  q: z.string().trim().max(200).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  inStock: z.stringbool().optional(),
  sort: z.enum(['relevance', 'price_asc', 'price_desc', 'name', 'featured']).default('relevance'),
});

export const ProductPage = pageOf(ProductCard).extend({
  facets: z.object({
    categories: z.array(z.object({ category: Category, count: z.number().int() })),
  }),
});

export const SuggestQuery = z.object({
  q: z.string().trim().min(1).max(200),
});

export const Suggestion = z.object({
  id: z.string(),
  name: z.string(),
});

export const SuggestResponse = z.object({
  items: z.array(Suggestion).max(8),
});

export type Category = z.infer<typeof Category>;
export type ProductCard = z.infer<typeof ProductCard>;
export type Product = z.infer<typeof Product>;
export type ProductListQuery = z.infer<typeof ProductListQuery>;
export type ProductPage = z.infer<typeof ProductPage>;
export type SuggestQuery = z.infer<typeof SuggestQuery>;
export type Suggestion = z.infer<typeof Suggestion>;
export type SuggestResponse = z.infer<typeof SuggestResponse>;
