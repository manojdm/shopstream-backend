import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { ComplementGeneratorService } from '../modules/discovery/complement-generator.service';

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn', 'log'] });
  try {
    const generator = app.get(ComplementGeneratorService);
    const result = await generator.generate();
    console.log(`generated ${result.generated} / skipped ${result.skipped}`);
  } finally {
    await app.close();
  }
}

void main();
