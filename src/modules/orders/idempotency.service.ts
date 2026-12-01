import { Injectable } from '@nestjs/common';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterDrizzleOrm } from '@nestjs-cls/transactional-adapter-drizzle-orm';
import { and, eq, lt } from 'drizzle-orm';
import type { Db } from '../../infrastructure/database/database.module';
import { idempotencyKeys } from '../../infrastructure/database/schema';

export class IdempotencyConflict extends Error {
  constructor() {
    super('idempotency key is already claimed');
    this.name = 'IdempotencyConflict';
  }
}

@Injectable()
export class IdempotencyService {
  constructor(private readonly txHost: TransactionHost<TransactionalAdapterDrizzleOrm<Db>>) {}

  private get db() {
    return this.txHost.tx;
  }

  async deleteExpired(): Promise<void> {
    await this.db.delete(idempotencyKeys).where(lt(idempotencyKeys.expiresAt, new Date()));
  }

  async claim(scope: string, key: string, requestHash: string): Promise<void> {
    await this.db
      .delete(idempotencyKeys)
      .where(
        and(
          eq(idempotencyKeys.scope, scope),
          eq(idempotencyKeys.key, key),
          lt(idempotencyKeys.expiresAt, new Date()),
        ),
      );
    const inserted = await this.db
      .insert(idempotencyKeys)
      .values({ scope, key, requestHash })
      .onConflictDoNothing()
      .returning({ key: idempotencyKeys.key });
    if (inserted.length === 0) throw new IdempotencyConflict();
  }

  async attach(scope: string, key: string, orderId: string): Promise<void> {
    await this.db
      .update(idempotencyKeys)
      .set({ orderId })
      .where(and(eq(idempotencyKeys.scope, scope), eq(idempotencyKeys.key, key)));
  }

  async find(scope: string, key: string): Promise<{ requestHash: string; orderId: string | null } | null> {
    const [row] = await this.db
      .select({ requestHash: idempotencyKeys.requestHash, orderId: idempotencyKeys.orderId })
      .from(idempotencyKeys)
      .where(and(eq(idempotencyKeys.scope, scope), eq(idempotencyKeys.key, key)))
      .limit(1);
    return row ?? null;
  }
}
