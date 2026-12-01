import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../../infrastructure/database/database.module';
import type { CoPurchaseHit, OrderInsights } from './order-insights.port';

@Injectable()
export class OrderInsightsRepository implements OrderInsights {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  async coPurchase(productId: string): Promise<CoPurchaseHit[]> {
    const result = await this.db.execute(sql`
      SELECT ol2.product_id AS id, count(*)::int AS count
      FROM order_lines ol1
      JOIN order_lines ol2 ON ol1.order_id = ol2.order_id AND ol2.product_id <> ol1.product_id
      JOIN orders o ON o.id = ol1.order_id AND o.status = 'PLACED'
      WHERE ol1.product_id = ${productId}
      GROUP BY ol2.product_id
      HAVING count(*) >= 2
    `);
    return result.rows.flatMap((row) => {
      if (!row || typeof row !== 'object') return [];
      const record = row;
      const id = record.id;
      const count = typeof record.count === 'number' ? record.count : Number(record.count);
      if (typeof id !== 'string' || !Number.isFinite(count)) return [];
      return [{ productId: id, count }];
    });
  }
}
