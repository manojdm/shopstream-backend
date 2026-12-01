import { Injectable } from '@nestjs/common';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterDrizzleOrm } from '@nestjs-cls/transactional-adapter-drizzle-orm';
import { and, asc, desc, eq, sql, type SQL } from 'drizzle-orm';
import type { OrderListQuery, OrderSource } from '@shopstream/contracts';
import { DomainError } from '../../common/errors/domain-error';
import type { Db } from '../../infrastructure/database/database.module';
import { orderLines, orders, products } from '../../infrastructure/database/schema';
import type { OrderRef } from './order-ref';
import { OrderNumberGenerator } from './order-number.generator';

export interface NewOrderLine {
  lineNo: number;
  productId: string;
  skuSnapshot: string;
  nameSnapshot: string;
  imageUrlSnapshot: string | null;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
}

export interface OrderLineView extends NewOrderLine {
  currentProduct: { name: string; priceCents: number; status: string } | null;
}

export interface OrderView {
  id: string;
  orderNumber: string;
  customerEmail: string;
  status: 'PLACED' | 'CANCELLED';
  source: OrderSource;
  currency: string;
  subtotalCents: number;
  itemCount: number;
  placedAt: Date;
  cancelledAt: Date | null;
  cancelReason: string | null;
  lines: OrderLineView[];
}

@Injectable()
export class OrdersRepository {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterDrizzleOrm<Db>>,
    private readonly numbers: OrderNumberGenerator,
  ) {}

  private get db() {
    return this.txHost.tx;
  }

  async insertOrderWithLines(
    input: {
      customerEmail: string;
      source: OrderSource;
      subtotalCents: number;
      itemCount: number;
    },
    lines: NewOrderLine[],
  ): Promise<string> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const orderNumber = this.numbers.next();
      try {
        return await this.db.transaction(async (savepoint) => {
          const [order] = await savepoint
            .insert(orders)
            .values({
              orderNumber,
              customerEmail: input.customerEmail,
              source: input.source,
              subtotalCents: input.subtotalCents,
              itemCount: input.itemCount,
              currency: 'USD',
              status: 'PLACED',
            })
            .returning({ id: orders.id });
          if (!order) {
            throw new DomainError('INTERNAL_ERROR', 500, 'order insert did not return an id');
          }
          await savepoint.insert(orderLines).values(
            lines.map((line) => ({
              orderId: order.id,
              lineNo: line.lineNo,
              productId: line.productId,
              skuSnapshot: line.skuSnapshot,
              nameSnapshot: line.nameSnapshot,
              imageUrlSnapshot: line.imageUrlSnapshot,
              unitPriceCents: line.unitPriceCents,
              quantity: line.quantity,
              lineTotalCents: line.lineTotalCents,
            })),
          );
          return order.id;
        });
      } catch (error) {
        if (uniqueConstraint(error) !== 'orders_order_number_unique' || attempt === 2) throw error;
      }
    }
    throw new DomainError('INTERNAL_ERROR', 500, 'could not allocate an order number');
  }

  async findByRef(ref: OrderRef): Promise<OrderView | null> {
    const [order] = await this.db.select().from(orders).where(refWhere(ref)).limit(1);
    if (!order) return null;
    return this.hydrate(order);
  }

  async lockByRef(ref: OrderRef): Promise<OrderView | null> {
    const [order] = await this.db.select().from(orders).where(refWhere(ref)).for('update').limit(1);
    if (!order) return null;
    return this.hydrate(order);
  }

  async markCancelled(id: string, reason: string | null): Promise<void> {
    await this.db
      .update(orders)
      .set({
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelReason: reason,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, id));
  }

  async list(query: OrderListQuery): Promise<{ rows: OrderView[]; total: number }> {
    const where = and(
      eq(orders.customerEmail, query.customerEmail),
      query.status ? eq(orders.status, query.status) : undefined,
    );
    const page = await this.db
      .select({ order: orders, total: sql<number>`count(*) over ()::int` })
      .from(orders)
      .where(where)
      .orderBy(desc(orders.placedAt), asc(orders.id))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);
    if (page.length === 0) {
      const [countRow] = await this.db
        .select({ total: sql<number>`count(*)::int` })
        .from(orders)
        .where(where);
      return { rows: [], total: countRow?.total ?? 0 };
    }
    const hydrated = await Promise.all(page.map((row) => this.hydrate(row.order)));
    return { rows: hydrated, total: page[0]?.total ?? 0 };
  }

  private async hydrate(order: typeof orders.$inferSelect): Promise<OrderView> {
    const lines = await this.db
      .select({
        line: orderLines,
        name: products.name,
        priceCents: products.priceCents,
        status: products.status,
      })
      .from(orderLines)
      .leftJoin(products, eq(orderLines.productId, products.id))
      .where(eq(orderLines.orderId, order.id))
      .orderBy(asc(orderLines.lineNo));
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      customerEmail: order.customerEmail,
      status: order.status,
      source: order.source,
      currency: order.currency,
      subtotalCents: order.subtotalCents,
      itemCount: order.itemCount,
      placedAt: order.placedAt,
      cancelledAt: order.cancelledAt,
      cancelReason: order.cancelReason,
      lines: lines.map((row) => ({
        lineNo: row.line.lineNo,
        productId: row.line.productId,
        skuSnapshot: row.line.skuSnapshot,
        nameSnapshot: row.line.nameSnapshot,
        imageUrlSnapshot: row.line.imageUrlSnapshot,
        unitPriceCents: row.line.unitPriceCents,
        quantity: row.line.quantity,
        lineTotalCents: row.line.lineTotalCents,
        currentProduct:
          row.name === null || row.priceCents === null || row.status === null
            ? null
            : { name: row.name, priceCents: row.priceCents, status: row.status },
      })),
    };
  }
}

function refWhere(ref: OrderRef): SQL {
  return ref.kind === 'id' ? eq(orders.id, ref.value) : eq(orders.orderNumber, ref.value);
}

function uniqueConstraint(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  if ('constraint' in error && typeof error.constraint === 'string') return error.constraint;
  if ('cause' in error) return uniqueConstraint(error.cause);
  return undefined;
}
