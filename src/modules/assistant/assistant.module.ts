import { Module } from '@nestjs/common';
import { AiModule } from '../../infrastructure/ai/ai.module';
import { AssistantController } from './assistant.controller';
import { AssistantOrchestrator } from './assistant.orchestrator';
import { SessionStore } from './session.store';
import { StorefrontApiClient } from './storefront-api.client';
import { STOREFRONT } from './storefront.port';
import { ToolRegistry } from './assistant.tools';

@Module({
  imports: [AiModule],
  controllers: [AssistantController],
  providers: [
    AssistantOrchestrator,
    SessionStore,
    ToolRegistry,
    StorefrontApiClient,
    { provide: STOREFRONT, useExisting: StorefrontApiClient },
  ],
})
export class AssistantModule {}
