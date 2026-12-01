export interface StockLine {
  productId: string;
  quantity: number;
}

export interface ReservedProduct {
  productId: string;
  sku: string;
  name: string;
  imageUrl: string | null;
  priceCents: number;
  stockLevel: number;
}

export interface InventoryPort {
  /** Decrements stock inside the ambient transaction. One statement per line, sorted by product id. */
  reserve(lines: StockLine[]): Promise<ReservedProduct[]>;
  release(lines: StockLine[]): Promise<void>;
}

export const INVENTORY_PORT = Symbol('INVENTORY_PORT');
