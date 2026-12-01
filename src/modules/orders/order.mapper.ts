import type { Order, OrderLine, OrderSummary } from '@shopstream/contracts';
import { centsToAmount } from '../../common/money';
import type { OrderView } from './orders.repository';

export class OrderMapper {
  toOrder(order: OrderView): Order {
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      customerEmail: order.customerEmail,
      status: order.status,
      source: order.source,
      currency: order.currency.trim(),
      subtotal: centsToAmount(order.subtotalCents),
      subtotalCents: order.subtotalCents,
      itemCount: order.itemCount,
      lines: order.lines.map((line) => this.toLine(line)),
      placedAt: order.placedAt.toISOString(),
      cancelledAt: order.cancelledAt ? order.cancelledAt.toISOString() : null,
      cancelReason: order.cancelReason,
    };
  }

  toSummary(order: OrderView): OrderSummary {
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      subtotal: centsToAmount(order.subtotalCents),
      currency: order.currency.trim(),
      itemCount: order.itemCount,
      placedAt: order.placedAt.toISOString(),
      source: order.source,
      lineNames: order.lines.slice(0, 3).map((line) => line.nameSnapshot),
    };
  }

  private toLine(line: OrderView['lines'][number]): OrderLine {
    return {
      lineNo: line.lineNo,
      productId: line.productId,
      sku: line.skuSnapshot,
      name: line.nameSnapshot,
      imageUrl: line.imageUrlSnapshot,
      unitPrice: centsToAmount(line.unitPriceCents),
      unitPriceCents: line.unitPriceCents,
      quantity: line.quantity,
      lineTotal: centsToAmount(line.lineTotalCents),
      lineTotalCents: line.lineTotalCents,
      currentProduct: line.currentProduct
        ? {
            name: line.currentProduct.name,
            price: centsToAmount(line.currentProduct.priceCents),
            status: line.currentProduct.status,
          }
        : null,
    };
  }
}
