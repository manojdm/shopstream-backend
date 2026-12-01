import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { EmbeddingsModule } from '../embeddings/embeddings.module';
import { OrdersModule } from '../orders/orders.module';
import { AiModule } from '../../infrastructure/ai/ai.module';
import { ComplementGeneratorService } from './complement-generator.service';
import { DiscoveryRepository } from './discovery.repository';
import { CategoryFallbackProvider } from './providers/category-fallback.provider';
import { CompositeRelatedItemsProvider } from './providers/composite.provider';
import { CoPurchaseProvider } from './providers/co-purchase.provider';
import { LlmComplementProvider } from './providers/llm-complement.provider';
import { RuleComplementProvider } from './providers/rule-complement.provider';
import { VectorSimilarProvider } from './providers/vector-similar.provider';
import { RelatedController } from './related.controller';
import { RELATED_ITEMS_PROVIDERS, type RelatedItemsProvider } from './related-items.provider';
import { RelatedService } from './related.service';

@Module({
  imports: [CatalogModule, EmbeddingsModule, AiModule, OrdersModule],
  controllers: [RelatedController],
  providers: [
    DiscoveryRepository,
    VectorSimilarProvider,
    CategoryFallbackProvider,
    RuleComplementProvider,
    LlmComplementProvider,
    CoPurchaseProvider,
    {
      provide: RELATED_ITEMS_PROVIDERS,
      useFactory: (...providers: RelatedItemsProvider[]) => providers,
      inject: [
        VectorSimilarProvider,
        CategoryFallbackProvider,
        RuleComplementProvider,
        LlmComplementProvider,
        CoPurchaseProvider,
      ],
    },
    CompositeRelatedItemsProvider,
    RelatedService,
    ComplementGeneratorService,
  ],
  exports: [ComplementGeneratorService, RelatedService],
})
export class DiscoveryModule {}
