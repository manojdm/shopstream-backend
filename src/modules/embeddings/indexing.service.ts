import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import type { ReindexResult } from '@shopstream/contracts';
import { DomainError } from '../../common/errors/domain-error';
import { env } from '../../config/env';
import {
  EMBEDDING_GATEWAY,
  type EmbeddingGateway,
} from '../../infrastructure/ai/embedding/embedding.gateway';
import { PRODUCT_CHANGED, type ProductChangedEvent } from '../catalog/events/product-changed.event';
import { EmbeddingSourceRepository } from './embedding-source.repository';
import { EmbeddingTextBuilder } from './embedding-text.builder';
import { VECTOR_INDEX, type VectorIndex } from './vector-index.port';

const BATCH_SIZE = 64;

export interface IndexingSnapshot {
  state: 'IDLE' | 'RUNNING';
  done: number;
  total: number;
}

@Injectable()
export class IndexingService implements OnApplicationBootstrap {
  private readonly logger = new Logger(IndexingService.name);
  private tail: Promise<void> = Promise.resolve();
  private state: IndexingSnapshot['state'] = 'IDLE';
  private done = 0;
  private total = 0;

  constructor(
    private readonly sources: EmbeddingSourceRepository,
    @Inject(EMBEDDING_GATEWAY) private readonly gateway: EmbeddingGateway,
    @Inject(VECTOR_INDEX) private readonly index: VectorIndex,
    private readonly text: EmbeddingTextBuilder,
  ) {}

  onApplicationBootstrap(): void {
    if (!env.INDEX_ON_STARTUP) return;
    if (!this.gateway.isAvailable()) {
      this.logger.warn('startup reindex skipped: embeddings are not configured');
      return;
    }
    void this.reindex({ onlyStale: true }).catch((error: unknown) => {
      this.logger.error({ err: error }, 'startup reindex failed');
    });
  }

  @OnEvent(PRODUCT_CHANGED)
  onProductChanged(event: ProductChangedEvent): void {
    if (!this.gateway.isAvailable() || event.productIds.length === 0) return;
    void this.reindex({ onlyStale: true, productIds: event.productIds }).catch((error: unknown) => {
      this.logger.error({ err: error, productIds: event.productIds }, 'product change reindex failed');
    });
  }

  snapshot(): IndexingSnapshot {
    return { state: this.state, done: this.done, total: this.total };
  }

  reindex(opts: { onlyStale: boolean; productIds?: string[] }): Promise<ReindexResult> {
    const run = this.tail.then(() => this.reindexNow(opts));
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async reindexNow(opts: { onlyStale: boolean; productIds?: string[] }): Promise<ReindexResult> {
    if (!this.gateway.isAvailable()) {
      this.logger.warn('skipping reindex: embeddings are not available');
      return { embedded: 0, skipped: 0 };
    }
    if (opts.productIds && opts.productIds.length === 0) return { embedded: 0, skipped: 0 };

    const rows = await this.sources.products(opts.productIds);
    const hashes = await this.sources.contentHashes(opts.productIds);

    const pending: { productId: string; text: string; contentHash: string }[] = [];
    let skipped = 0;
    for (const row of rows) {
      const built = this.text.build({
        name: row.name,
        category: row.category,
        shortDescription: row.shortDescription,
        description: row.description,
        tags: row.tags,
        attributes: row.attributes,
      });
      if (opts.onlyStale && hashes.get(row.id) === built.contentHash) {
        skipped += 1;
        continue;
      }
      pending.push({ productId: row.id, text: built.text, contentHash: built.contentHash });
    }

    this.state = 'RUNNING';
    this.total = rows.length;
    this.done = skipped;
    let embedded = 0;
    try {
      for (let offset = 0; offset < pending.length; offset += BATCH_SIZE) {
        const batch = pending.slice(offset, offset + BATCH_SIZE);
        const vectors = await this.gateway.embedBatch(batch.map((item) => item.text));
        await this.index.upsert(
          batch.map((item, index) => {
            const vector = vectors[index];
            if (!vector) {
              throw new DomainError('INTERNAL_ERROR', 500, `missing embedding for ${item.productId}`);
            }
            return { productId: item.productId, vector, contentHash: item.contentHash, text: item.text };
          }),
        );
        embedded += batch.length;
        this.done += batch.length;
      }
      return { embedded, skipped };
    } finally {
      this.state = 'IDLE';
    }
  }
}
