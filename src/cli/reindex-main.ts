import { Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { NestFactory } from '@nestjs/core';
import { EmbeddingsModule } from '../modules/embeddings/embeddings.module';
import { IndexingService } from '../modules/embeddings/indexing.service';

@Module({ imports: [EventEmitterModule.forRoot(), EmbeddingsModule] })
class ReindexModule {}

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(ReindexModule, { logger: ['error', 'warn'] });
  try {
    const indexing = app.get(IndexingService);
    const result = await indexing.reindex({ onlyStale: !process.argv.includes('--full') });
    console.log(`embedded ${result.embedded} / skipped ${result.skipped}`);
  } finally {
    await app.close();
  }
}

void main();
