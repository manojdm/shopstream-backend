import { Injectable } from '@nestjs/common';
import type { Product, ProductListQuery, ProductPage, SuggestResponse } from '@shopstream/contracts';
import { NotFoundError } from '../../common/errors/domain-error';
import { ProductMapper } from './product.mapper';
import { ProductsRepository } from './products.repository';

@Injectable()
export class ProductsService {
  constructor(
    private readonly products: ProductsRepository,
    private readonly mapper: ProductMapper,
  ) {}

  async list(query: ProductListQuery): Promise<ProductPage> {
    const filters = {
      category: query.category,
      q: query.q,
      minPrice: query.minPrice,
      maxPrice: query.maxPrice,
      inStock: query.inStock,
      sort: query.sort,
      page: query.page,
      pageSize: query.pageSize,
    };
    const [{ rows, total }, facets] = await Promise.all([
      this.products.list(filters),
      this.products.categoryCounts(filters),
    ]);
    return {
      items: rows.map((row) => this.mapper.toCard(row)),
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / query.pageSize),
      facets: { categories: facets },
    };
  }

  async get(id: string): Promise<Product> {
    const row = await this.products.findById(id);
    if (!row || row.status === 'ARCHIVED') {
      throw new NotFoundError('PRODUCT_NOT_FOUND', `No product with id ${id}.`);
    }
    return this.mapper.toProduct(row);
  }

  async suggest(prefix: string): Promise<SuggestResponse> {
    const items = await this.products.suggest(prefix);
    return { items };
  }
}
