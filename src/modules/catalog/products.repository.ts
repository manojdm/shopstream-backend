import { Injectable } from '@nestjs/common';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterDrizzleOrm } from '@nestjs-cls/transactional-adapter-drizzle-orm';
import { and, asc, desc, eq, gt, gte, ilike, inArray, lte, ne, sql, type SQL } from 'drizzle-orm';
import type { ProductListQuery } from '@shopstream/contracts';
import { dollarsToCents } from '../../common/money';
import type { Db } from '../../infrastructure/database/database.module';
import { products } from '../../infrastructure/database/schema';
import type { ProductRow } from './product.mapper';

export interface ProductListFilters {
  category?: ProductListQuery['category'];
  q?: string;
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  sort: ProductListQuery['sort'];
  page: number;
  pageSize: number;
}

@Injectable()
export class ProductsRepository {
  constructor(private readonly txHost: TransactionHost<TransactionalAdapterDrizzleOrm<Db>>) {}

  private get db() {
    return this.txHost.tx;
  }

  async list(filters: ProductListFilters): Promise<{ rows: ProductRow[]; total: number }> {
    const where = this.where(filters, true);
    if (filters.sort === 'featured') return this.featured(where, filters);
    const rows = await this.db
      .select({ product: products, total: sql<number>`count(*) over ()::int` })
      .from(products)
      .where(where)
      .orderBy(...this.order(filters))
      .limit(filters.pageSize)
      .offset((filters.page - 1) * filters.pageSize);

    if (rows.length > 0) {
      return { rows: rows.map((row) => row.product), total: rows[0]?.total ?? 0 };
    }

    const [countRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(products)
      .where(where);
    return { rows: [], total: countRow?.total ?? 0 };
  }

  async categoryCounts(
    filters: ProductListFilters,
  ): Promise<{ category: ProductRow['category']; count: number }[]> {
    return this.db
      .select({
        category: products.category,
        count: sql<number>`count(*)::int`,
      })
      .from(products)
      .where(this.where(filters, false))
      .groupBy(products.category)
      .orderBy(asc(products.category));
  }

  async findById(id: string): Promise<ProductRow | null> {
    const [row] = await this.db.select().from(products).where(eq(products.id, id)).limit(1);
    return row ?? null;
  }

  async findByIds(ids: string[]): Promise<ProductRow[]> {
    if (ids.length === 0) return [];
    return this.db.select().from(products).where(inArray(products.id, ids));
  }

  async suggest(prefix: string): Promise<{ id: string; name: string }[]> {
    const escaped = escapeLike(prefix);
    const prefixHits = await this.db
      .select({ id: products.id, name: products.name })
      .from(products)
      .where(and(ne(products.status, 'ARCHIVED'), ilike(products.name, `${escaped}%`)))
      .orderBy(asc(products.name))
      .limit(8);

    const fuzzyHits = await this.db
      .select({
        id: products.id,
        name: products.name,
        score: sql<number>`similarity(${products.name}, ${prefix})`,
      })
      .from(products)
      .where(
        and(
          ne(products.status, 'ARCHIVED'),
          sql`${products.name} % ${prefix}`,
          sql`${products.name} not ilike ${`${escaped}%`}`,
        ),
      )
      .orderBy(sql`similarity(${products.name}, ${prefix}) desc`, asc(products.name))
      .limit(8);

    const seen = new Set(prefixHits.map((hit) => hit.id));
    const merged = [
      ...prefixHits,
      ...fuzzyHits
        .filter((hit) => !seen.has(hit.id))
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)),
    ];
    return merged.slice(0, 8).map(({ id, name }) => ({ id, name }));
  }

  async reserveOne(
    productId: string,
    quantity: number,
  ): Promise<{
    id: string;
    sku: string;
    name: string;
    imageUrl: string | null;
    priceCents: number;
    stockLevel: number;
  } | null> {
    const [row] = await this.db
      .update(products)
      .set({
        stockLevel: sql`${products.stockLevel} - ${quantity}`,
        status: sql`case when ${products.stockLevel} - ${quantity} = 0 then 'OUT_OF_STOCK'::product_status else ${products.status} end`,
        updatedAt: sql`now()`,
      })
      .where(
        and(eq(products.id, productId), eq(products.status, 'ACTIVE'), gte(products.stockLevel, quantity)),
      )
      .returning({
        id: products.id,
        sku: products.sku,
        name: products.name,
        imageUrl: products.imageUrl,
        priceCents: products.priceCents,
        stockLevel: products.stockLevel,
      });
    return row ?? null;
  }

  async findStock(ids: string[]): Promise<Pick<ProductRow, 'id' | 'name' | 'stockLevel' | 'status'>[]> {
    if (ids.length === 0) return [];
    return this.db
      .select({
        id: products.id,
        name: products.name,
        stockLevel: products.stockLevel,
        status: products.status,
      })
      .from(products)
      .where(inArray(products.id, ids));
  }

  async distinctTags(): Promise<string[]> {
    const result = await this.db.execute(sql`select distinct unnest(tags) as tag from products order by tag`);
    return result.rows.flatMap((row) => {
      if (!row || typeof row !== 'object') return [];
      const tag = row.tag;
      return typeof tag === 'string' && tag.length > 0 ? [tag] : [];
    });
  }

  async releaseOne(productId: string, quantity: number): Promise<void> {
    await this.db
      .update(products)
      .set({
        stockLevel: sql`${products.stockLevel} + ${quantity}`,
        status: sql`case when ${products.status} = 'OUT_OF_STOCK' and ${products.stockLevel} + ${quantity} > 0 then 'ACTIVE'::product_status else ${products.status} end`,
        updatedAt: sql`now()`,
      })
      .where(eq(products.id, productId));
  }

  private where(filters: ProductListFilters, includeCategory: boolean): SQL | undefined {
    const minCents = filters.minPrice === undefined ? undefined : dollarsToCents(filters.minPrice);
    const maxCents = filters.maxPrice === undefined ? undefined : dollarsToCents(filters.maxPrice);
    return and(
      ne(products.status, 'ARCHIVED'),
      includeCategory && filters.category ? eq(products.category, filters.category) : undefined,
      filters.q ? this.keyword(filters.q) : undefined,
      minCents === undefined ? undefined : gte(products.priceCents, minCents),
      maxCents === undefined ? undefined : lte(products.priceCents, maxCents),
      filters.inStock ? gt(products.stockLevel, 0) : undefined,
    );
  }

  private keyword(q: string): SQL {
    const pattern = `%${escapeLike(q)}%`;
    return sql`(${ilike(products.name, pattern)} or exists (select 1 from unnest(${products.tags}) as tag where tag ilike ${pattern}))`;
  }

  private async featured(
    where: SQL | undefined,
    filters: ProductListFilters,
  ): Promise<{ rows: ProductRow[]; total: number }> {
    const rows = await this.db.select().from(products).where(where).orderBy(asc(products.id));
    const ranked = interleave(rows);
    const start = (filters.page - 1) * filters.pageSize;
    return { rows: ranked.slice(start, start + filters.pageSize), total: ranked.length };
  }

  private order(filters: ProductListFilters): SQL[] {
    const id = asc(products.id);
    if (filters.sort === 'price_asc') return [asc(products.priceCents), id];
    if (filters.sort === 'price_desc') return [desc(products.priceCents), id];
    if (filters.sort === 'name') return [asc(products.name), id];
    if (filters.q) return [sql`similarity(${products.name}, ${filters.q}) desc`, id];
    return [asc(products.name), id];
  }
}

function interleave(rows: ProductRow[]): ProductRow[] {
  const inStock = rows.filter((row) => row.stockLevel > 0 && row.status === 'ACTIVE');
  const rest = rows.filter((row) => !(row.stockLevel > 0 && row.status === 'ACTIVE'));
  const buckets: Record<ProductRow['category'], ProductRow[]> = {
    ELECTRONICS: [],
    APPAREL: [],
    HOME: [],
  };
  for (const row of inStock) buckets[row.category].push(row);
  const mixed: ProductRow[] = [];
  const order = ['ELECTRONICS', 'APPAREL', 'HOME'] as const;
  const longest = Math.max(...order.map((category) => buckets[category].length), 0);
  for (let index = 0; index < longest; index += 1) {
    for (const category of order) {
      const row = buckets[category][index];
      if (row) mixed.push(row);
    }
  }
  return [...mixed, ...rest];
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}
