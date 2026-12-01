import { Injectable } from '@nestjs/common';
import type { Product, ProductListQuery, ProductPage } from '@shopstream/contracts';
import { ProductMapper } from './product.mapper';
import { ProductsRepository } from './products.repository';
import { ProductsService } from './products.service';

/** Read facade for other modules. They must not touch the products table themselves. */
@Injectable()
export class CatalogReader {
  constructor(
    private readonly products: ProductsRepository,
    private readonly mapper: ProductMapper,
    private readonly listing: ProductsService,
  ) {}

  async getById(id: string): Promise<Product | null> {
    const row = await this.products.findById(id);
    return row ? this.mapper.toProduct(row) : null;
  }

  async getByIds(ids: string[]): Promise<Product[]> {
    const rows = await this.products.findByIds(ids);
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.flatMap((id) => {
      const row = byId.get(id);
      return row ? [this.mapper.toProduct(row)] : [];
    });
  }

  distinctTags(): Promise<string[]> {
    return this.products.distinctTags();
  }

  list(query: ProductListQuery): Promise<ProductPage> {
    return this.listing.list(query);
  }
}
