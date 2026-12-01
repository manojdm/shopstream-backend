import { Module } from '@nestjs/common';
import { AiModule } from '../../infrastructure/ai/ai.module';
import { DatabaseModule } from '../../infrastructure/database/database.module';
import { CatalogModule } from '../catalog/catalog.module';
import { QueryUnderstandingService } from './query/query-understanding.service';
import { ExactMatchRetriever } from './retrieval/exact-match.retriever';
import { HybridRepository } from './retrieval/hybrid.repository';
import { SearchController } from './search.controller';
import { SearchEventsRepository } from './search-events.repository';
import { SearchService } from './search.service';

@Module({
  imports: [DatabaseModule, AiModule, CatalogModule],
  controllers: [SearchController],
  providers: [
    SearchService,
    QueryUnderstandingService,
    HybridRepository,
    ExactMatchRetriever,
    SearchEventsRepository,
  ],
  exports: [SearchService],
})
export class SearchModule {}
