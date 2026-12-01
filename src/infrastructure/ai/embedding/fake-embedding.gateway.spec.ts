import { EMBEDDING_DIMENSIONS } from '../../../config/constants';
import { FakeEmbeddingGateway } from './fake-embedding.gateway';

function cosine(left: number[], right: number[]): number {
  let dot = 0;
  for (let index = 0; index < left.length; index += 1) {
    dot += (left[index] ?? 0) * (right[index] ?? 0);
  }
  return dot;
}

describe('FakeEmbeddingGateway', () => {
  const gateway = new FakeEmbeddingGateway();

  it('builds a normalized vector and ranks shared wording closer', async () => {
    const commute = await gateway.embedText('wireless earbuds for commuting on the train');
    const similar = await gateway.embedText('wireless earbuds for commuting to work');
    const unrelated = await gateway.embedText('pour over kettle for slow coffee');
    expect(commute).toHaveLength(EMBEDDING_DIMENSIONS);
    const length = Math.hypot(...commute);
    expect(length).toBeCloseTo(1, 5);
    expect(cosine(commute, similar)).toBeGreaterThan(cosine(commute, unrelated));
  });
});
