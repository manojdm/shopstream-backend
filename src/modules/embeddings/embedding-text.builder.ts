import { Injectable } from '@nestjs/common';
import { sha256 } from '../../common/hashing';
import { EMBEDDING_MODEL_KEY } from '../../config/constants';

export interface EmbeddableProduct {
  name: string;
  category: string;
  shortDescription: string;
  description: string;
  tags: string[];
  attributes: Record<string, string | number>;
}

@Injectable()
export class EmbeddingTextBuilder {
  build(product: EmbeddableProduct): { text: string; contentHash: string } {
    const lines = [
      product.name,
      `Category: ${product.category.toLowerCase()}`,
      `${product.shortDescription}.`,
      product.description,
      `Good for: ${product.tags.join(', ')}`,
    ];
    const attributes = Object.entries(product.attributes)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, value]) => `${key}: ${value}`);
    if (attributes.length > 0) lines.push(attributes.join('\n'));
    const text = lines.join('\n');
    return { text, contentHash: sha256(`${EMBEDDING_MODEL_KEY}\n${text}`) };
  }
}
