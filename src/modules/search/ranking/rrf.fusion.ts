import type { ServedMode } from '@shopstream/contracts';
import { SEARCH } from '../../../config/constants';

export interface HybridRow {
  id: string;
  simRaw: number | null;
  rnkRaw: number | null;
  simRw: number | null;
  rnkRw: number | null;
  kwScore: number | null;
  rnkKw: number | null;
  tgScore: number | null;
  rnkTg: number | null;
}

export interface ListWeights {
  vecRawOnly: number;
  vecRaw: number;
  vecRewrite: number;
  fts: number;
  trigram: number;
}

export interface Fused extends HybridRow {
  fused: number;
}

export function fuse(rows: HybridRow[], weights: ListWeights, k: number): Fused[] {
  return rows
    .map((row) => {
      const part = (rank: number | null, weight: number) => (rank ? weight / (k + rank) : 0);
      const fused =
        part(row.rnkRaw, row.rnkRw ? weights.vecRaw : weights.vecRawOnly) +
        part(row.rnkRw, weights.vecRewrite) +
        part(row.rnkKw, weights.fts) +
        part(row.rnkTg, weights.trigram);
      return { ...row, fused };
    })
    .sort((left, right) => right.fused - left.fused || left.id.localeCompare(right.id));
}

export function maxFused(weights: ListWeights, k: number, hasRewrite: boolean): number {
  const sum = hasRewrite
    ? weights.vecRaw + weights.vecRewrite + weights.fts + weights.trigram
    : weights.vecRawOnly + weights.fts + weights.trigram;
  return sum / (k + 1);
}

export function displayScore(fused: number, maximum: number): number {
  if (maximum <= 0) return 0;
  const score = Math.min(1, Math.max(0, fused / maximum));
  return Math.round(score * 100) / 100;
}

export function weightsFor(mode: ServedMode): ListWeights {
  const base = SEARCH.weights;
  if (mode === 'KEYWORD' || mode === 'KEYWORD_FALLBACK') {
    const sum = base.fts + base.trigram;
    return {
      vecRawOnly: 0,
      vecRaw: 0,
      vecRewrite: 0,
      fts: base.fts / sum,
      trigram: base.trigram / sum,
    };
  }
  if (mode === 'SEMANTIC') {
    const scale = 1 / base.vecRawOnly;
    return {
      vecRawOnly: base.vecRawOnly * scale,
      vecRaw: base.vecRaw * scale,
      vecRewrite: base.vecRewrite * scale,
      fts: 0,
      trigram: 0,
    };
  }
  return { ...base };
}
