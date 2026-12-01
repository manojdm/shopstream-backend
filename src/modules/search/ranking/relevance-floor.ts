import { SEARCH } from '../../../config/constants';
import type { Fused } from './rrf.fusion';

/** Drops weak vector-only hits. A keyword match is never removed. */
export function applyFloor<T extends Fused>(rows: T[]): T[] {
  const sims = rows.flatMap((row) => (row.simRaw === null ? [] : [row.simRaw]));
  const topSim = sims.length > 0 ? Math.max(...sims) : 0;
  const threshold = Math.max(SEARCH.floor.absolute, topSim - SEARCH.floor.belowTop);
  return rows.filter((row) => {
    if (row.rnkKw !== null || row.rnkTg !== null) return true;
    if (row.simRaw === null) return true;
    return row.simRaw >= threshold;
  });
}
