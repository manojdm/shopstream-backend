import { Module, type OnModuleInit } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { IdempotencyService } from './idempotency.service';
import { OrderInsightsRepository } from './order-insights.repository';
import { ORDER_INSIGHTS } from './order-insights.port';
import { OrderMapper } from './order.mapper';
import { OrderNumberGenerator } from './order-number.generator';
import { OrdersController } from './orders.controller';
import { OrdersRepository } from './orders.repository';
import { OrdersService } from './orders.service';

@Module({
  imports: [CatalogModule],
  controllers: [OrdersController],
  providers: [
    OrdersService,
    OrdersRepository,
    OrderInsightsRepository,
    { provide: ORDER_INSIGHTS, useExisting: OrderInsightsRepository },
    IdempotencyService,
    OrderNumberGenerator,
    OrderMapper,
  ],
  exports: [ORDER_INSIGHTS],
})
export class OrdersModule implements OnModuleInit {
  constructor(private readonly idempotency: IdempotencyService) {}

  async onModuleInit(): Promise<void> {
    await this.idempotency.deleteExpired();
  }
}
