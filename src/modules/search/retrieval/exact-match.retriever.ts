import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { dollarsToCents } from '../../../common/money';
import { DRIZZLE, type Db } from '../../../infrastructure/database/database.module';

export interface ExactMatchQuery {
  text: string;
  category?: 'ELECTRONICS' | 'APPAREL' | 'HOME';
  minPrice?: number;
  maxPrice?: number;
  inStockOnly: boolean;
}

@Injectable()
export class ExactMatchRetriever {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  async find(query: ExactMatchQuery): Promise<string | null> {
    const minCents = query.minPrice === undefined ? null : dollarsToCents(query.minPrice);
    const maxCents = query.maxPrice === undefined ? null : dollarsToCents(query.maxPrice);
    const result = await this.db.execute<{ id: string }>(sql`
      SELECT id FROM products
      WHERE status <> 'ARCHIVED'
        AND (upper(sku) = upper(${query.text}) OR lower(name) = lower(${query.text}))
        AND (${query.category ?? null}::text IS NULL OR category::text = ${query.category ?? null})
        AND (${minCents}::int IS NULL OR price_cents >= ${minCents})
        AND (${maxCents}::int IS NULL OR price_cents <= ${maxCents})
        AND (NOT ${query.inStockOnly} OR stock_level > 0)
      LIMIT 1
    `);
    return result.rows[0]?.id ?? null;
  }
}
