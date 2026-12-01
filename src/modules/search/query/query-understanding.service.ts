import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Interpretation } from '@shopstream/contracts';
import { LRUCache } from 'lru-cache';
import { SEARCH } from '../../../config/constants';
import { LLM_GATEWAY, type LlmGateway } from '../../../infrastructure/ai/llm/llm.gateway';
import { CatalogReader } from '../../catalog/catalog.reader';
import { acceptUnderstanding, UnderstandingSchema, type AcceptedUnderstanding } from './query-understanding';
import { normalizeQuery } from './query-normalizer';
import { understandingPrompt } from './understanding.prompt';

@Injectable()
export class QueryUnderstandingService {
  private readonly logger = new Logger(QueryUnderstandingService.name);
  private readonly cache = new LRUCache<string, AcceptedUnderstanding>({ max: 500, ttl: 3_600_000 });

  constructor(
    @Inject(LLM_GATEWAY) private readonly llm: LlmGateway,
    private readonly catalog: CatalogReader,
  ) {}

  async interpret(query: string): Promise<Interpretation | null> {
    const key = normalizeQuery(query).folded;
    if (!key) return null;
    const cached = this.cache.get(key);
    if (cached) return toInterpretation(cached, 'CACHE');
    if (!this.llm.isAvailable()) return null;

    try {
      const tags = await this.catalog.distinctTags();
      const pending = this.llm
        .completeJson({
          system: understandingPrompt(tags),
          user: query,
          schema: UnderstandingSchema,
          schemaName: 'query_understanding',
          timeoutMs: SEARCH.understandingTimeoutMs,
        })
        .catch((error: unknown) => {
          this.logger.warn({ err: error, query }, 'query understanding failed');
          return null;
        });
      const raced = await firstOf(pending, SEARCH.understandingTimeoutMs);
      if (raced.timedOut) {
        this.logger.warn({ query }, 'query understanding timed out');
        return null;
      }
      if (!raced.value) return null;
      const accepted = acceptUnderstanding(query, raced.value, new Set(tags));
      this.cache.set(key, accepted);
      return toInterpretation(accepted, 'LLM');
    } catch (error) {
      this.logger.warn({ err: error, query }, 'query understanding failed');
      return null;
    }
  }
}

function toInterpretation(accepted: AcceptedUnderstanding, source: Interpretation['source']): Interpretation {
  return {
    rewrittenQuery: accepted.rewrittenQuery,
    filters: accepted.filters,
    boosts: accepted.boosts,
    source,
  };
}

function firstOf<T>(
  promise: Promise<T | null>,
  timeoutMs: number,
): Promise<{ value: T | null; timedOut: boolean }> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ value: null, timedOut: true }), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve({ value, timedOut: false });
      },
      () => {
        clearTimeout(timer);
        resolve({ value: null, timedOut: false });
      },
    );
  });
}
