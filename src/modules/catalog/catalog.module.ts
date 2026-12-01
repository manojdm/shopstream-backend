import { Module } from '@nestjs/common';
import { CatalogReader } from './catalog.reader';
import { InventoryService } from './inventory.service';
import { INVENTORY_PORT } from './inventory.port';
import { ProductMapper } from './product.mapper';
import { ProductsController } from './products.controller';
import { ProductsRepository } from './products.repository';
import { ProductsService } from './products.service';

@Module({
  controllers: [ProductsController],
  providers: [
    ProductsRepository,
    ProductsService,
    ProductMapper,
    CatalogReader,
    InventoryService,
    { provide: INVENTORY_PORT, useExisting: InventoryService },
  ],
  exports: [CatalogReader, INVENTORY_PORT],
})
export class CatalogModule {}
