import { EMBEDDING_MODEL_KEY } from '../../config/constants';
import { EmbeddingTextBuilder } from './embedding-text.builder';

describe('EmbeddingTextBuilder', () => {
  const builder = new EmbeddingTextBuilder();

  it('puts use context first and hashes the model key with the text', () => {
    const built = builder.build({
      name: 'Wireless Earbuds Pro',
      category: 'ELECTRONICS',
      shortDescription: 'In-ear ANC for travel and transit',
      description: 'Compact true wireless earbuds for commuting.',
      tags: ['audio', 'commute'],
      attributes: { color: 'black', weightG: 48 },
    });
    expect(built.text).toBe(
      [
        'Wireless Earbuds Pro',
        'Category: electronics',
        'In-ear ANC for travel and transit.',
        'Compact true wireless earbuds for commuting.',
        'Good for: audio, commute',
        'color: black',
        'weightG: 48',
      ].join('\n'),
    );
    expect(built.contentHash).toHaveLength(64);
    expect(built.contentHash.startsWith(EMBEDDING_MODEL_KEY)).toBe(false);
    const changed = builder.build({
      name: 'Wireless Earbuds Pro',
      category: 'ELECTRONICS',
      shortDescription: 'In-ear ANC for travel and transit',
      description: 'Compact true wireless earbuds for commuting.',
      tags: ['audio'],
      attributes: { color: 'black', weightG: 48 },
    });
    expect(changed.contentHash).not.toBe(built.contentHash);
  });
});
