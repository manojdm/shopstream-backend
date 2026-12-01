import type { Product, ProductCard } from '@shopstream/contracts';
import { centsToAmount } from '../../common/money';
import type { products } from '../../infrastructure/database/schema';

export type ProductRow = typeof products.$inferSelect;

/** Card fields of a product that was already mapped for the API. */
export function toProductCard(product: Product): ProductCard {
  return {
    id: product.id,
    sku: product.sku,
    name: product.name,
    shortDescription: product.shortDescription,
    category: product.category,
    price: product.price,
    priceCents: product.priceCents,
    currency: product.currency,
    stockLevel: product.stockLevel,
    status: product.status,
    imageUrl: product.imageUrl,
    tags: product.tags,
  };
}

export class ProductMapper {
  toCard(row: ProductRow): ProductCard {
    return {
      id: row.id,
      sku: row.sku,
      name: row.name,
      shortDescription: row.shortDescription,
      category: row.category,
      price: centsToAmount(row.priceCents),
      priceCents: row.priceCents,
      currency: row.currency.trim(),
      stockLevel: row.stockLevel,
      status: row.status,
      imageUrl: row.imageUrl,
      tags: row.tags,
    };
  }

  toProduct(row: ProductRow): Product {
    return {
      ...this.toCard(row),
      description: row.description,
      attributes: row.attributes,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
