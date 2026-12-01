import { SEARCH } from '../../../config/constants';
import type { Product } from '@shopstream/contracts';

export interface SoftBoosts {
  categories: string[];
  tags: string[];
}

export function applyBoost(
  fused: number,
  product: Product,
  boosts: SoftBoosts,
): { score: number; labels: string[] } {
  let factor = 1;
  const labels: string[] = [];
  if (product.status === 'OUT_OF_STOCK' || product.stockLevel === 0) {
    factor *= SEARCH.boosts.outOfStock;
    labels.push('out-of-stock');
  } else {
    labels.push('in-stock');
  }
  if (boosts.categories.includes(product.category)) {
    factor *= SEARCH.boosts.softCategory;
    labels.push(`category:${product.category}`);
  }
  if (boosts.tags.some((tag) => product.tags.includes(tag))) {
    factor *= SEARCH.boosts.softTag;
    labels.push('tag');
  }
  return { score: fused * factor, labels };
}
