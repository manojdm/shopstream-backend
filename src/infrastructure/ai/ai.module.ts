import { Module } from '@nestjs/common';
import { EMBEDDING_GATEWAY } from './embedding/embedding.gateway';
import { OpenAiEmbeddingGateway } from './embedding/openai-embedding.gateway';
import { LLM_GATEWAY } from './llm/llm.gateway';
import { OpenAiLlmGateway } from './llm/openai-llm.gateway';

@Module({
  providers: [
    { provide: EMBEDDING_GATEWAY, useClass: OpenAiEmbeddingGateway },
    { provide: LLM_GATEWAY, useClass: OpenAiLlmGateway },
  ],
  exports: [EMBEDDING_GATEWAY, LLM_GATEWAY],
})
export class AiModule {}
