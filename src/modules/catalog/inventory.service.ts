import { Injectable } from '@nestjs/common';
import type { StockIssue } from '@shopstream/contracts';
import { InsufficientStockError, NotFoundError } from '../../common/errors/domain-error';
import type { InventoryPort, ReservedProduct, StockLine } from './inventory.port';
import { ProductsRepository } from './products.repository';

@Injectable()
export class InventoryService implements InventoryPort {
  constructor(private readonly products: ProductsRepository) {}

  async reserve(lines: StockLine[]): Promise<ReservedProduct[]> {
    const sorted = [...lines].sort((a, b) => a.productId.localeCompare(b.productId));
    const reserved: ReservedProduct[] = [];
    const failed: StockLine[] = [];

    for (const line of sorted) {
      const row = await this.products.reserveOne(line.productId, line.quantity);
      if (!row) {
        failed.push(line);
        continue;
      }
      reserved.push({
        productId: row.id,
        sku: row.sku,
        name: row.name,
        imageUrl: row.imageUrl,
        priceCents: row.priceCents,
        stockLevel: row.stockLevel,
      });
    }

    if (failed.length === 0) return reserved;

    const stock = await this.products.findStock(failed.map((line) => line.productId));
    const byId = new Map(stock.map((row) => [row.id, row]));
    const missing = failed.filter((line) => !byId.has(line.productId));
    if (missing.length > 0) {
      const ids = missing.map((line) => line.productId).join(', ');
      throw new NotFoundError('PRODUCT_NOT_FOUND', `Unknown product ${ids}.`);
    }

    const issues: StockIssue[] = failed.map((line) => {
      const row = byId.get(line.productId);
      const available = row && row.status === 'ACTIVE' ? row.stockLevel : 0;
      return {
        productId: line.productId,
        name: row?.name ?? null,
        requested: line.quantity,
        available,
      };
    });
    throw new InsufficientStockError(issues);
  }

  async release(lines: StockLine[]): Promise<void> {
    const sorted = [...lines].sort((a, b) => a.productId.localeCompare(b.productId));
    for (const line of sorted) {
      await this.products.releaseOne(line.productId, line.quantity);
    }
  }
}
