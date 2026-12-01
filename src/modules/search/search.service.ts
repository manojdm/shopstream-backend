import { Inject, Injectable, Logger } from '@nestjs/common';
import { APIConnectionTimeoutError } from 'openai';
import type {
  CompareResponse,
  FallbackReason,
  Interpretation,
  SearchResult,
  SemanticSearchRequest,
  SemanticSearchResponse,
  ServedMode,
} from '@shopstream/contracts';
import { CircuitOpenError } from '../../common/circuit-breaker';
import { ServiceUnavailableError } from '../../common/errors/domain-error';
import { SEARCH } from '../../config/constants';
import {
  EMBEDDING_GATEWAY,
  type EmbeddingGateway,
} from '../../infrastructure/ai/embedding/embedding.gateway';
import { CatalogReader } from '../catalog/catalog.reader';
import { normalizeQuery } from './query/query-normalizer';
import { QueryUnderstandingService } from './query/query-understanding.service';
import { buildTsquery } from './query/tsquery.builder';
import { applyBoost, type SoftBoosts } from './ranking/business-boosts';
import { applyFloor } from './ranking/relevance-floor';
import { fuse, maxFused, weightsFor, type Fused, type HybridRow } from './ranking/rrf.fusion';
import { ExactMatchRetriever } from './retrieval/exact-match.retriever';
import { HybridRepository } from './retrieval/hybrid.repository';
import { SearchEventsRepository } from './search-events.repository';
import { toSearchResult } from './search-result.mapper';

const EMPTY_BOOSTS: SoftBoosts = { categories: [], tags: [] };

@Injectable()
export class SearchService {
  private readonly logger = new Logger(SearchService.name);

  constructor(
    @Inject(EMBEDDING_GATEWAY) private readonly embeddings: EmbeddingGateway,
    private readonly hybrid: HybridRepository,
    private readonly exact: ExactMatchRetriever,
    private readonly catalog: CatalogReader,
    private readonly events: SearchEventsRepository,
    private readonly understanding: QueryUnderstandingService,
  ) {}

  async compare(request: SemanticSearchRequest): Promise<CompareResponse> {
    const [keyword, semantic, hybrid] = await Promise.all([
      this.catalog.list({
        q: request.query,
        page: 1,
        pageSize: request.limit,
        sort: 'relevance',
        category: request.filters.category,
        minPrice: request.filters.minPrice,
        maxPrice: request.filters.maxPrice,
        inStock: request.filters.inStockOnly || undefined,
      }),
      this.search({ ...request, mode: 'SEMANTIC', interpret: false }),
      this.search({ ...request, mode: 'HYBRID', interpret: false }),
    ]);
    return { keyword: keyword.items, semantic, hybrid };
  }

  async search(request: SemanticSearchRequest): Promise<SemanticSearchResponse> {
    const started = Date.now();
    const normalized = normalizeQuery(request.query);
    const [embedded, interpretation] = await Promise.all([
      request.mode === 'KEYWORD'
        ? Promise.resolve({ vector: null, reason: null })
        : this.embedRaw(normalized.folded),
      request.interpret ? this.understanding.interpret(request.query) : Promise.resolve(null),
    ]);
    let servedMode: ServedMode = request.mode;
    const fallbackReason: FallbackReason | null = embedded.reason;
    if (fallbackReason) servedMode = 'KEYWORD_FALLBACK';
    const rewriteVector = await this.embedRewrite(
      interpretation,
      normalized.folded,
      embedded.vector !== null,
    );
    const filters = appliedFilters(request, interpretation);

    const includeVectors = servedMode === 'HYBRID' || servedMode === 'SEMANTIC';
    const includeKeyword = servedMode !== 'SEMANTIC';
    let rows: HybridRow[];
    let exactId: string | null;
    try {
      [rows, exactId] = await Promise.all([
        this.hybrid.retrieve({
          rawVector: embedded.vector,
          rewriteVector,
          tsquery: buildTsquery(normalized.folded),
          text: normalized.folded,
          category: filters.category,
          minPrice: filters.minPrice,
          maxPrice: filters.maxPrice,
          inStockOnly: filters.inStockOnly,
          includeVectors,
          includeKeyword,
        }),
        this.exact.find({
          text: normalized.display,
          category: filters.category,
          minPrice: filters.minPrice,
          maxPrice: filters.maxPrice,
          inStockOnly: filters.inStockOnly,
        }),
      ]);
    } catch (error) {
      if (error instanceof ServiceUnavailableError) throw error;
      this.logger.error({ err: error, query: normalized.display }, 'search query failed');
      throw new ServiceUnavailableError('SEARCH_UNAVAILABLE', 'Search is temporarily unavailable.');
    }

    const weights = weightsFor(servedMode);
    const fused = fuse(rows, weights, SEARCH.rrfK);
    const candidateIds = [...new Set([...fused.map((row) => row.id), ...(exactId ? [exactId] : [])])];
    const products = await this.catalog.getByIds(candidateIds);
    const byId = new Map(products.map((product) => [product.id, product]));
    const boosted: Array<Fused & { labels: string[] }> = [];
    for (const row of fused) {
      const product = byId.get(row.id);
      if (!product) continue;
      const boost = applyBoost(row.fused, product, interpretation?.boosts ?? EMPTY_BOOSTS);
      boosted.push({ ...row, fused: boost.score, labels: boost.labels });
    }
    boosted.sort((left, right) => right.fused - left.fused || left.id.localeCompare(right.id));
    const ranked = this.pin(applyFloor(boosted), exactId);
    const maximum = maxFused(weights, SEARCH.rrfK, rewriteVector !== null);
    const results: SearchResult[] = [];
    for (const row of ranked) {
      if (results.length >= request.limit) break;
      const product = byId.get(row.id);
      if (!product) continue;
      results.push(
        toSearchResult(results.length + 1, row.fused, maximum, row.labels, product, row, normalized.folded),
      );
    }

    const tookMs = Date.now() - started;
    void this.events
      .insert({
        query: request.query,
        normalizedQuery: normalized.folded,
        requestedMode: request.mode,
        servedMode,
        fallbackReason,
        filters: { ...filters },
        resultIds: results.map((result) => result.productId),
        topSimilarity: results[0]?.match.semantic?.similarity ?? null,
        latencyMs: tookMs,
        sessionId: request.sessionId,
      })
      .catch((error: unknown) => {
        this.logger.warn({ err: error }, 'search event was not recorded');
      });

    return {
      query: request.query,
      searchMode: servedMode,
      fallbackReason,
      interpretation,
      results,
      tookMs,
    };
  }

  private pin(
    floored: Array<Fused & { labels: string[] }>,
    exactId: string | null,
  ): Array<Fused & { labels: string[] }> {
    if (!exactId) return floored;
    const pinned = floored.find((row) => row.id === exactId);
    const rest = floored.filter((row) => row.id !== exactId);
    const head = pinned ?? {
      id: exactId,
      simRaw: null,
      rnkRaw: null,
      simRw: null,
      rnkRw: null,
      kwScore: null,
      rnkKw: null,
      tgScore: null,
      rnkTg: null,
      fused: maxFused(weightsFor('HYBRID'), SEARCH.rrfK, false),
      labels: ['exact'],
    };
    return [head, ...rest];
  }

  private async embedRaw(text: string): Promise<{ vector: number[] | null; reason: FallbackReason | null }> {
    if (!this.embeddings.isAvailable()) {
      const reason = this.embeddings.circuitState() === 'OPEN' ? 'CIRCUIT_OPEN' : 'EMBEDDINGS_NOT_CONFIGURED';
      return { vector: null, reason };
    }
    try {
      return { vector: await this.embeddings.embedText(text), reason: null };
    } catch (error) {
      const reason = reasonFor(error);
      this.logger.warn({ err: error, reason }, 'query embedding failed');
      return { vector: null, reason };
    }
  }

  private async embedRewrite(
    interpretation: Interpretation | null,
    foldedQuery: string,
    vectorsAvailable: boolean,
  ): Promise<number[] | null> {
    const rewritten = interpretation?.rewrittenQuery;
    if (!rewritten || !vectorsAvailable) return null;
    const folded = normalizeQuery(rewritten).folded;
    if (!folded || folded === foldedQuery) return null;
    try {
      return await this.embeddings.embedText(folded);
    } catch (error) {
      this.logger.warn({ err: error }, 'rewritten query embedding failed');
      return null;
    }
  }
}

function appliedFilters(
  request: SemanticSearchRequest,
  interpretation: Interpretation | null,
): {
  category?: SemanticSearchRequest['filters']['category'];
  minPrice?: number;
  maxPrice?: number;
  inStockOnly: boolean;
} {
  const understood = interpretation?.filters;
  return {
    category: request.filters.category ?? understood?.category ?? undefined,
    minPrice: tighter(request.filters.minPrice, understood?.minPrice, Math.max),
    maxPrice: tighter(request.filters.maxPrice, understood?.maxPrice, Math.min),
    inStockOnly: request.filters.inStockOnly,
  };
}

function tighter(
  requested: number | undefined,
  understood: number | null | undefined,
  pick: (...values: number[]) => number,
): number | undefined {
  const values = [requested, understood].filter((value): value is number => typeof value === 'number');
  return values.length === 0 ? undefined : pick(...values);
}

function reasonFor(error: unknown): FallbackReason {
  if (error instanceof CircuitOpenError) return 'CIRCUIT_OPEN';
  if (error instanceof ServiceUnavailableError && error.detail.includes('not configured')) {
    return 'EMBEDDINGS_NOT_CONFIGURED';
  }
  if (
    error instanceof APIConnectionTimeoutError ||
    (error instanceof Error && error.name === 'TimeoutError')
  ) {
    return 'EMBEDDING_TIMEOUT';
  }
  return 'EMBEDDING_ERROR';
}
