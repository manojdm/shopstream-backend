import { applyFloor } from './relevance-floor';
import type { Fused } from './rrf.fusion';

function fused(partial: Partial<Fused> & { id: string }): Fused {
  return {
    simRaw: null,
    rnkRaw: null,
    simRw: null,
    rnkRw: null,
    kwScore: null,
    rnkKw: null,
    tgScore: null,
    rnkTg: null,
    fused: 0,
    ...partial,
  };
}

describe('applyFloor', () => {
  it('drops a weak vector-only hit and keeps a keyword hit below the same similarity', () => {
    const kept = applyFloor([
      fused({ id: 'top', simRaw: 0.7, rnkRaw: 1 }),
      fused({ id: 'weak', simRaw: 0.2, rnkRaw: 2 }),
      fused({ id: 'keyword', simRaw: 0.1, rnkRaw: 3, rnkKw: 1 }),
    ]);
    expect(kept.map((row) => row.id)).toEqual(['top', 'keyword']);
  });
});
