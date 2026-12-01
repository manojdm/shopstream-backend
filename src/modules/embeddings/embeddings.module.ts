import { Module } from '@nestjs/common';
import { AiModule } from '../../infrastructure/ai/ai.module';
import { DatabaseModule } from '../../infrastructure/database/database.module';
import { EmbeddingSourceRepository } from './embedding-source.repository';
import { EmbeddingTextBuilder } from './embedding-text.builder';
import { IndexingService } from './indexing.service';
import { PgVectorIndex } from './pgvector.index';
import { VECTOR_INDEX } from './vector-index.port';

@Module({
  imports: [DatabaseModule, AiModule],
  providers: [
    EmbeddingSourceRepository,
    EmbeddingTextBuilder,
    PgVectorIndex,
    { provide: VECTOR_INDEX, useExisting: PgVectorIndex },
    IndexingService,
  ],
  exports: [IndexingService, VECTOR_INDEX, EmbeddingTextBuilder],
})
export class EmbeddingsModule {}
