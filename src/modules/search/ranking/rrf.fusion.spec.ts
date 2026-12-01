import { SEARCH } from '../../../config/constants';
import { fuse, weightsFor, type HybridRow } from './rrf.fusion';

function row(partial: Partial<HybridRow> & { id: string }): HybridRow {
  return {
    simRaw: null,
    rnkRaw: null,
    simRw: null,
    rnkRw: null,
    kwScore: null,
    rnkKw: null,
    tgScore: null,
    rnkTg: null,
    ...partial,
  };
}

describe('fuse', () => {
  const weights = weightsFor('HYBRID');

  it('uses the raw-only vector weight when there is no rewrite and breaks ties by id', () => {
    const fused = fuse(
      [row({ id: 'B', rnkRaw: 1, simRaw: 0.5 }), row({ id: 'A', rnkRaw: 1, simRaw: 0.5 })],
      weights,
      SEARCH.rrfK,
    );
    expect(fused.map((item) => item.id)).toEqual(['A', 'B']);
    expect(fused[0]?.fused).toBeCloseTo(weights.vecRawOnly / (SEARCH.rrfK + 1));
  });

  it('adds a rewrite list and ignores a missing keyword list', () => {
    const fused = fuse([row({ id: 'A', rnkRaw: 2, rnkRw: 1 })], weights, SEARCH.rrfK);
    const expected = weights.vecRaw / (SEARCH.rrfK + 2) + weights.vecRewrite / (SEARCH.rrfK + 1);
    expect(fused[0]?.fused).toBeCloseTo(expected);
  });

  it('gives keyword mode no vector contribution', () => {
    const keyword = weightsFor('KEYWORD');
    const fused = fuse([row({ id: 'A', rnkRaw: 1, rnkKw: 1 })], keyword, SEARCH.rrfK);
    expect(fused[0]?.fused).toBeCloseTo(keyword.fts / (SEARCH.rrfK + 1));
    expect(keyword.fts + keyword.trigram).toBeCloseTo(1);
  });
});
