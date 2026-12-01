import { Module } from '@nestjs/common';
import { AiModule } from '../../infrastructure/ai/ai.module';
import { EmbeddingsModule } from '../embeddings/embeddings.module';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

@Module({
  imports: [AiModule, EmbeddingsModule],
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}
