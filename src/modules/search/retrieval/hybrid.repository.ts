import { Inject, Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import { dollarsToCents } from '../../../common/money';
import { EMBEDDING_MODEL_KEY, SEARCH } from '../../../config/constants';
import { DRIZZLE, type Db } from '../../../infrastructure/database/database.module';
import type { HybridRow } from '../ranking/rrf.fusion';

export interface HybridQuery {
  rawVector: number[] | null;
  rewriteVector: number[] | null;
  tsquery: string;
  text: string;
  category?: 'ELECTRONICS' | 'APPAREL' | 'HOME';
  minPrice?: number;
  maxPrice?: number;
  inStockOnly: boolean;
  includeVectors: boolean;
  includeKeyword: boolean;
}

@Injectable()
export class HybridRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  async retrieve(query: HybridQuery): Promise<HybridRow[]> {
    const rawVector = query.includeVectors ? query.rawVector : null;
    const rewriteVector = query.includeVectors ? query.rewriteVector : null;
    const tsquery = query.includeKeyword ? query.tsquery : '';
    const text = query.includeKeyword ? query.text : '';
    const minCents = query.minPrice === undefined ? null : dollarsToCents(query.minPrice);
    const maxCents = query.maxPrice === undefined ? null : dollarsToCents(query.maxPrice);
    const result = await this.db.execute(
      hybridSql({
        rawVector,
        rewriteVector,
        tsquery,
        text,
        category: query.category ?? null,
        minCents,
        maxCents,
        inStockOnly: query.inStockOnly,
        candidates: SEARCH.candidates,
      }),
    );
    return result.rows.map((row) => toRow(asHybridRow(row)));
  }
}

interface HybridSqlRow {
  id: string;
  sim_raw: number | string | null;
  rnk_raw: number | string | null;
  sim_rw: number | string | null;
  rnk_rw: number | string | null;
  kw_score: number | string | null;
  rnk_kw: number | string | null;
  tg_score: number | string | null;
  rnk_tg: number | string | null;
}

function hybridSql(input: {
  rawVector: number[] | null;
  rewriteVector: number[] | null;
  tsquery: string;
  text: string;
  category: string | null;
  minCents: number | null;
  maxCents: number | null;
  inStockOnly: boolean;
  candidates: number;
}): SQL {
  const raw = vectorParam(input.rawVector);
  const rewrite = vectorParam(input.rewriteVector);
  return sql`
    WITH filtered AS (
      SELECT p.id FROM products p
      WHERE p.status <> 'ARCHIVED'
        AND (${input.category}::text IS NULL OR p.category::text = ${input.category})
        AND (${input.minCents}::int IS NULL OR p.price_cents >= ${input.minCents})
        AND (${input.maxCents}::int IS NULL OR p.price_cents <= ${input.maxCents})
        AND (NOT ${input.inStockOnly} OR p.stock_level > 0)
    ),
    vec_raw AS (
      SELECT id, sim, row_number() OVER (ORDER BY dist) AS rnk FROM (
        SELECT e.product_id AS id,
               e.embedding <=> ${raw} AS dist,
               1 - (e.embedding <=> ${raw}) AS sim
        FROM product_embeddings e
        JOIN filtered f ON f.id = e.product_id
        WHERE ${raw} IS NOT NULL AND e.model_key = ${EMBEDDING_MODEL_KEY}
        ORDER BY dist
        LIMIT ${input.candidates}
      ) s
    ),
    vec_rw AS (
      SELECT id, sim, row_number() OVER (ORDER BY dist) AS rnk FROM (
        SELECT e.product_id AS id,
               e.embedding <=> ${rewrite} AS dist,
               1 - (e.embedding <=> ${rewrite}) AS sim
        FROM product_embeddings e
        JOIN filtered f ON f.id = e.product_id
        WHERE ${rewrite} IS NOT NULL AND e.model_key = ${EMBEDDING_MODEL_KEY}
        ORDER BY dist
        LIMIT ${input.candidates}
      ) s
    ),
    kw AS (
      SELECT id, score, row_number() OVER (ORDER BY score DESC) AS rnk FROM (
        SELECT p.id, ts_rank_cd(p.search_tsv, to_tsquery('english', ${input.tsquery}), 32) AS score
        FROM products p
        JOIN filtered f ON f.id = p.id
        WHERE ${input.tsquery} <> '' AND p.search_tsv @@ to_tsquery('english', ${input.tsquery})
        ORDER BY score DESC
        LIMIT ${input.candidates}
      ) s
    ),
    trgm AS (
      SELECT id, score, row_number() OVER (ORDER BY score DESC) AS rnk FROM (
        SELECT p.id, similarity(p.name, ${input.text}) AS score
        FROM products p
        JOIN filtered f ON f.id = p.id
        WHERE ${input.text} <> '' AND p.name % ${input.text}
        ORDER BY score DESC
        LIMIT 20
      ) s
    )
    SELECT id,
           vr.sim AS sim_raw, vr.rnk AS rnk_raw,
           vw.sim AS sim_rw, vw.rnk AS rnk_rw,
           kw.score AS kw_score, kw.rnk AS rnk_kw,
           tg.score AS tg_score, tg.rnk AS rnk_tg
    FROM vec_raw vr
    FULL JOIN vec_rw vw USING (id)
    FULL JOIN kw USING (id)
    FULL JOIN trgm tg USING (id)
  `;
}

function vectorParam(vector: number[] | null): SQL {
  return vector ? sql`${JSON.stringify(vector)}::vector` : sql`NULL::vector`;
}

function asHybridRow(value: unknown): HybridSqlRow {
  if (!value || typeof value !== 'object') throw new Error('search row was not an object');
  const row = value as Record<string, unknown>;
  const id = row.id;
  if (typeof id !== 'string') throw new Error('search row was missing an id');
  return {
    id,
    sim_raw: asRawNumber(row.sim_raw),
    rnk_raw: asRawNumber(row.rnk_raw),
    sim_rw: asRawNumber(row.sim_rw),
    rnk_rw: asRawNumber(row.rnk_rw),
    kw_score: asRawNumber(row.kw_score),
    rnk_kw: asRawNumber(row.rnk_kw),
    tg_score: asRawNumber(row.tg_score),
    rnk_tg: asRawNumber(row.rnk_tg),
  };
}

function asRawNumber(value: unknown): number | string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' || typeof value === 'string') return value;
  return null;
}

function toRow(row: HybridSqlRow): HybridRow {
  return {
    id: row.id,
    simRaw: asNumber(row.sim_raw),
    rnkRaw: asNumber(row.rnk_raw),
    simRw: asNumber(row.sim_rw),
    rnkRw: asNumber(row.rnk_rw),
    kwScore: asNumber(row.kw_score),
    rnkKw: asNumber(row.rnk_kw),
    tgScore: asNumber(row.tg_score),
    rnkTg: asNumber(row.rnk_tg),
  };
}

function asNumber(value: number | string | null): number | null {
  if (value === null || value === undefined) return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
