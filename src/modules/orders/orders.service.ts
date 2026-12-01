import { Inject, Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Transactional } from '@nestjs-cls/transactional';
import type {
  CancelOrderRequest,
  Order,
  OrderListQuery,
  OrderPage,
  PlaceOrderRequest,
} from '@shopstream/contracts';
import {
  IdempotencyKeyReusedError,
  NotFoundError,
  OrderNotCancellableError,
  PriceChangedError,
} from '../../common/errors/domain-error';
import { canonicalJson, sha256 } from '../../common/hashing';
import { INVENTORY_PORT, type InventoryPort, type StockLine } from '../catalog/inventory.port';
import { IdempotencyConflict, IdempotencyService } from './idempotency.service';
import { OrderMapper } from './order.mapper';
import { parseOrderRef, type OrderRef } from './order-ref';
import { OrdersRepository } from './orders.repository';

const ORDER_SCOPE = 'orders.create';

@Injectable()
export class OrdersService {
  constructor(
    @Inject(INVENTORY_PORT) private readonly inventory: InventoryPort,
    private readonly orders: OrdersRepository,
    private readonly idempotency: IdempotencyService,
    private readonly mapper: OrderMapper,
    private readonly events: EventEmitter2,
  ) {}

  async placeOrder(req: PlaceOrderRequest, idemKey?: string): Promise<{ order: Order; replayed: boolean }> {
    const lines = mergeLines(req.lines);
    const requestHash = sha256(canonicalJson({ email: req.customerEmail, lines, source: req.source }));
    try {
      const order = await this.placeOrderTx(req, lines, idemKey, requestHash);
      this.events.emit('product.changed', { productIds: lines.map((line) => line.productId) });
      this.events.emit('order.placed', { orderId: order.id });
      return { order, replayed: false };
    } catch (error) {
      if (error instanceof IdempotencyConflict && idemKey) {
        return { order: await this.replay(req, lines, idemKey, requestHash), replayed: true };
      }
      throw error;
    }
  }

  async get(ref: string, customerEmail?: string): Promise<Order> {
    const order = await this.requireOwned(parseOrderRef(ref), customerEmail, false);
    return this.mapper.toOrder(order);
  }

  async list(query: OrderListQuery): Promise<OrderPage> {
    const { rows, total } = await this.orders.list(query);
    return {
      items: rows.map((row) => this.mapper.toSummary(row)),
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / query.pageSize),
    };
  }

  async cancel(ref: string, body: CancelOrderRequest): Promise<Order> {
    const { order, restocked } = await this.cancelTx(parseOrderRef(ref), body);
    if (restocked) {
      this.events.emit('product.changed', { productIds: order.lines.map((line) => line.productId) });
    }
    return order;
  }

  @Transactional()
  async placeOrderTx(
    req: PlaceOrderRequest,
    lines: StockLine[],
    idemKey: string | undefined,
    requestHash: string,
  ): Promise<Order> {
    if (idemKey) await this.idempotency.claim(ORDER_SCOPE, idemKey, requestHash);
    const reserved = await this.inventory.reserve(lines);
    const byId = new Map(reserved.map((row) => [row.productId, row]));
    const built = lines.map((line, index) => {
      const snap = byId.get(line.productId);
      if (!snap) {
        throw new NotFoundError('PRODUCT_NOT_FOUND', `Unknown product ${line.productId}.`);
      }
      return {
        lineNo: index + 1,
        productId: line.productId,
        skuSnapshot: snap.sku,
        nameSnapshot: snap.name,
        imageUrlSnapshot: snap.imageUrl,
        unitPriceCents: snap.priceCents,
        quantity: line.quantity,
        lineTotalCents: snap.priceCents * line.quantity,
      };
    });
    const subtotalCents = built.reduce((sum, line) => sum + line.lineTotalCents, 0);
    if (req.expectedSubtotalCents !== undefined && req.expectedSubtotalCents !== subtotalCents) {
      throw new PriceChangedError(subtotalCents);
    }
    const orderId = await this.orders.insertOrderWithLines(
      {
        customerEmail: req.customerEmail,
        source: req.source,
        subtotalCents,
        itemCount: built.reduce((sum, line) => sum + line.quantity, 0),
      },
      built,
    );
    if (idemKey) await this.idempotency.attach(ORDER_SCOPE, idemKey, orderId);
    const stored = await this.orders.findByRef({ kind: 'id', value: orderId });
    if (!stored) throw new NotFoundError('ORDER_NOT_FOUND', 'The order was placed but could not be loaded.');
    return this.mapper.toOrder(stored);
  }

  @Transactional()
  async cancelTx(ref: OrderRef, body: CancelOrderRequest): Promise<{ order: Order; restocked: boolean }> {
    const existing = await this.requireOwned(ref, body.customerEmail, true);
    if (existing.status === 'CANCELLED') {
      return { order: this.mapper.toOrder(existing), restocked: false };
    }
    if (existing.status !== 'PLACED') throw new OrderNotCancellableError();
    await this.inventory.release(
      existing.lines.map((line) => ({ productId: line.productId, quantity: line.quantity })),
    );
    await this.orders.markCancelled(existing.id, body.reason ?? null);
    const updated = await this.orders.findByRef({ kind: 'id', value: existing.id });
    if (!updated) throw new NotFoundError('ORDER_NOT_FOUND', 'The cancelled order could not be loaded.');
    return { order: this.mapper.toOrder(updated), restocked: true };
  }

  private async replay(
    req: PlaceOrderRequest,
    lines: StockLine[],
    idemKey: string,
    requestHash: string,
  ): Promise<Order> {
    const row = await this.idempotency.find(ORDER_SCOPE, idemKey);
    if (!row) return this.placeOrderTx(req, lines, idemKey, requestHash);
    if (row.requestHash !== requestHash) throw new IdempotencyKeyReusedError();
    if (!row.orderId) return this.placeOrderTx(req, lines, undefined, requestHash);
    const order = await this.orders.findByRef({ kind: 'id', value: row.orderId });
    if (!order) throw new NotFoundError('ORDER_NOT_FOUND', 'The original order could not be loaded.');
    return this.mapper.toOrder(order);
  }

  private async requireOwned(ref: OrderRef, customerEmail: string | undefined, lock: boolean) {
    const order = lock ? await this.orders.lockByRef(ref) : await this.orders.findByRef(ref);
    if (!order || (customerEmail !== undefined && order.customerEmail !== customerEmail)) {
      throw new NotFoundError('ORDER_NOT_FOUND', 'No order matches that reference.');
    }
    return order;
  }
}

function mergeLines(lines: PlaceOrderRequest['lines']): StockLine[] {
  const totals = new Map<string, number>();
  for (const line of lines) {
    totals.set(line.productId, (totals.get(line.productId) ?? 0) + line.quantity);
  }
  return [...totals.entries()]
    .map(([productId, quantity]) => ({ productId, quantity }))
    .sort((left, right) => left.productId.localeCompare(right.productId));
}
