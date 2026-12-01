import { Injectable, Logger } from '@nestjs/common';
import { LRUCache } from 'lru-cache';
import OpenAI, { APIConnectionError, APIError } from 'openai';
import { CircuitBreaker, CircuitOpenError } from '../../../common/circuit-breaker';
import { ServiceUnavailableError } from '../../../common/errors/domain-error';
import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  EMBEDDING_MODEL_KEY,
  SEARCH,
} from '../../../config/constants';
import { env } from '../../../config/env';
import type { EmbeddingGateway } from './embedding.gateway';

const INDEX_TIMEOUT_MS = 30_000;
const INDEX_BATCH_LIMIT = 64;
const INDEX_BACKOFF_MS = [500, 1_000, 2_000] as const;

@Injectable()
export class OpenAiEmbeddingGateway implements EmbeddingGateway {
  readonly modelKey = EMBEDDING_MODEL_KEY;
  private readonly logger = new Logger(OpenAiEmbeddingGateway.name);
  private readonly client: OpenAI | null;
  private readonly breaker = new CircuitBreaker();
  private readonly cache = new LRUCache<string, number[]>({ max: 500, ttl: 3_600_000 });

  constructor() {
    this.client = env.OPENAI_API_KEY ? new OpenAI({ apiKey: env.OPENAI_API_KEY, maxRetries: 0 }) : null;
  }

  dimensions(): number {
    return EMBEDDING_DIMENSIONS;
  }

  isAvailable(): boolean {
    return this.client !== null && this.breaker.current() !== 'OPEN';
  }

  circuitState() {
    return this.breaker.current();
  }

  async embedText(text: string, opts?: { signal?: AbortSignal }): Promise<number[]> {
    const key = normalizeQuery(text);
    const cached = this.cache.get(key);
    if (cached) return cached;
    const [vector] = await this.embedOnce([key], SEARCH.embeddingTimeoutMs, opts?.signal);
    if (!vector) throw new Error('embedding response was empty');
    this.cache.set(key, vector);
    return vector;
  }

  async embedBatch(texts: string[], opts?: { signal?: AbortSignal }): Promise<number[][]> {
    if (texts.length === 0) return [];
    const vectors: number[][] = [];
    for (let offset = 0; offset < texts.length; offset += INDEX_BATCH_LIMIT) {
      const chunk = texts.slice(offset, offset + INDEX_BATCH_LIMIT);
      vectors.push(...(await this.embedWithRetry(chunk, opts?.signal)));
    }
    return vectors;
  }

  private async embedWithRetry(texts: string[], signal?: AbortSignal): Promise<number[][]> {
    let last: unknown;
    for (let attempt = 0; attempt <= INDEX_BACKOFF_MS.length; attempt += 1) {
      try {
        return await this.embedOnce(texts, INDEX_TIMEOUT_MS, signal);
      } catch (error) {
        last = error;
        const wait = INDEX_BACKOFF_MS[attempt];
        if (!isRetryable(error) || wait === undefined) throw error;
        this.logger.warn({ attempt, status: statusOf(error) }, 'retrying embedding batch');
        await delay(wait + Math.floor(Math.random() * 200), signal);
      }
    }
    throw last instanceof Error ? last : new Error('embedding batch failed');
  }

  private async embedOnce(texts: string[], timeoutMs: number, signal?: AbortSignal): Promise<number[][]> {
    const client = this.client;
    if (!client) {
      throw new ServiceUnavailableError('SEARCH_UNAVAILABLE', 'Embeddings are not configured.');
    }
    if (this.breaker.current() === 'OPEN') {
      throw new ServiceUnavailableError(
        'SEARCH_UNAVAILABLE',
        'The embedding service is temporarily unavailable.',
      );
    }
    const timeout = AbortSignal.timeout(timeoutMs);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      return await this.breaker.execute(async () => {
        const response = await client.embeddings.create(
          {
            model: EMBEDDING_MODEL,
            input: texts,
            dimensions: EMBEDDING_DIMENSIONS,
            encoding_format: 'float',
          },
          { signal: combined, maxRetries: 0, timeout: timeoutMs },
        );
        const ordered = [...response.data]
          .sort((left, right) => left.index - right.index)
          .map((row) => row.embedding);
        for (const vector of ordered) {
          if (vector.length !== EMBEDDING_DIMENSIONS) {
            throw new Error(`expected ${EMBEDDING_DIMENSIONS} dimensions, got ${vector.length}`);
          }
        }
        return ordered;
      });
    } catch (error) {
      if (error instanceof CircuitOpenError) {
        throw new ServiceUnavailableError(
          'SEARCH_UNAVAILABLE',
          'The embedding service is temporarily unavailable.',
        );
      }
      throw error;
    }
  }
}

function normalizeQuery(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

function isRetryable(error: unknown): boolean {
  if (error instanceof CircuitOpenError || error instanceof ServiceUnavailableError) return false;
  if (error instanceof APIError) return error.status === 429 || (error.status ?? 0) >= 500;
  return error instanceof APIConnectionError;
}

function statusOf(error: unknown): number | undefined {
  if (!(error instanceof APIError) || typeof error.status !== 'number') return undefined;
  return error.status;
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(signal.reason instanceof Error ? signal.reason : new Error('aborted'));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason instanceof Error ? signal.reason : new Error('aborted'));
      },
      { once: true },
    );
  });
}
