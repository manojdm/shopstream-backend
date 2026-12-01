import type { ProductCard } from '@shopstream/contracts';

export function similarReason(source: ProductCard, candidate: ProductCard): string {
  const shared = candidate.tags.filter((tag) => source.tags.includes(tag));
  if (candidate.category === source.category && shared.length > 0) {
    return `Same category · also great for ${shared.slice(0, 2).join(', ')}`;
  }
  if (source.price > 0 && candidate.price <= source.price * 0.85) return 'Similar style, lower price';
  return "Similar to what you're viewing";
}

export function ruleReason(template: string, sourceName: string): string {
  return template.replaceAll('{name}', sourceName);
}
