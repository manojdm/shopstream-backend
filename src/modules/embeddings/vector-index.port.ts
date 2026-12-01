export const VECTOR_INDEX = Symbol('VECTOR_INDEX');

export interface VectorFilter {
  category?: 'ELECTRONICS' | 'APPAREL' | 'HOME';
  minPriceCents?: number;
  maxPriceCents?: number;
  inStockOnly?: boolean;
}

export interface VectorQueryOptions {
  k: number;
  filter?: VectorFilter;
  excludeIds?: string[];
}

export interface VectorHit {
  productId: string;
  distance: number;
}

export interface VectorIndex {
  upsert(items: { productId: string; vector: number[]; contentHash: string; text: string }[]): Promise<void>;
  knnByVector(vector: number[], opts: VectorQueryOptions): Promise<VectorHit[]>;
  knnByProduct(productId: string, opts: VectorQueryOptions): Promise<VectorHit[]>;
  coverage(): Promise<{ indexed: number; total: number; modelKey: string }>;
}
