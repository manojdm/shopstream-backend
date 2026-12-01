import { Inject, Injectable, Logger } from '@nestjs/common';
import type { HealthReport } from '@shopstream/contracts';
import { sql } from 'drizzle-orm';
import { EMBEDDING_MODEL_KEY } from '../../config/constants';
import { DRIZZLE, type Db } from '../../infrastructure/database/database.module';
import {
  EMBEDDING_GATEWAY,
  type EmbeddingGateway,
} from '../../infrastructure/ai/embedding/embedding.gateway';
import { LLM_GATEWAY, type LlmGateway } from '../../infrastructure/ai/llm/llm.gateway';
import { IndexingService } from '../embeddings/indexing.service';
import { VECTOR_INDEX, type VectorIndex } from '../embeddings/vector-index.port';

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: Db,
    @Inject(EMBEDDING_GATEWAY) private readonly embeddings: EmbeddingGateway,
    @Inject(LLM_GATEWAY) private readonly llm: LlmGateway,
    @Inject(VECTOR_INDEX) private readonly vectors: VectorIndex,
    private readonly indexing: IndexingService,
  ) {}

  async report(): Promise<HealthReport> {
    const dbUp = await this.databaseUp();
    const coverage = dbUp
      ? await this.vectors.coverage()
      : { indexed: 0, total: 0, modelKey: EMBEDDING_MODEL_KEY };
    const embeddingsReady = this.embeddings.isAvailable();
    const llmReady = this.llm.isAvailable();
    return {
      status: dbUp ? 'ok' : 'error',
      db: dbUp ? 'up' : 'down',
      capabilities: {
        semanticSearch: embeddingsReady,
        queryUnderstanding: llmReady,
        assistant: llmReady,
      },
      embedding: {
        provider: 'openai',
        modelKey: EMBEDDING_MODEL_KEY,
        circuit: this.embeddings.circuitState(),
        coverage: { indexed: coverage.indexed, total: coverage.total },
      },
      indexing: this.indexing.snapshot(),
    };
  }

  private async databaseUp(): Promise<boolean> {
    try {
      await this.db.execute(sql`select 1`);
      return true;
    } catch (error) {
      this.logger.error({ err: error }, 'health check database query failed');
      return false;
    }
  }
}
