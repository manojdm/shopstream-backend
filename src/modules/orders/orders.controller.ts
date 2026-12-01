import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import type { Order, OrderPage } from '@shopstream/contracts';
import {
  CancelOrderRequest,
  Order as OrderSchema,
  OrderListQuery,
  OrderPage as OrderPageSchema,
  OrderRefQuery,
  PlaceOrderRequest,
} from '@shopstream/contracts';
import type { Response } from 'express';
import { createZodDto, ZodSerializerDto } from 'nestjs-zod';
import { OrdersService } from './orders.service';

class PlaceOrderDto extends createZodDto(PlaceOrderRequest) {}
class OrderDto extends createZodDto(OrderSchema) {}
class OrderPageDto extends createZodDto(OrderPageSchema) {}
class OrderListQueryDto extends createZodDto(OrderListQuery) {}
class OrderRefQueryDto extends createZodDto(OrderRefQuery) {}
class CancelOrderDto extends createZodDto(CancelOrderRequest) {}

@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  @HttpCode(201)
  @ZodSerializerDto(OrderDto)
  async place(
    @Body() body: PlaceOrderDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Order> {
    const key = idempotencyKey?.trim() ? idempotencyKey.trim() : undefined;
    const result = await this.orders.placeOrder(body, key);
    if (result.replayed) {
      res.status(200);
      res.setHeader('Idempotent-Replayed', 'true');
    }
    return result.order;
  }

  @Get()
  @ZodSerializerDto(OrderPageDto)
  list(@Query() query: OrderListQueryDto): Promise<OrderPage> {
    return this.orders.list(query);
  }

  @Get(':ref')
  @ZodSerializerDto(OrderDto)
  get(@Param('ref') ref: string, @Query() query: OrderRefQueryDto): Promise<Order> {
    return this.orders.get(ref, query.customerEmail);
  }

  @Post(':ref/cancel')
  @HttpCode(200)
  @ZodSerializerDto(OrderDto)
  cancel(@Param('ref') ref: string, @Body() body: CancelOrderDto): Promise<Order> {
    return this.orders.cancel(ref, body);
  }
}
