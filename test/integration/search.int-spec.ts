import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'http';
import request from 'supertest';
import type { CircuitState } from '../../src/common/circuit-breaker';
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL_KEY } from '../../src/config/constants';
import type { EmbeddingGateway } from '../../src/infrastructure/ai/embedding/embedding.gateway';
import { resetCatalog, startOrderDatabase, type OrderDatabase } from '../utils/pg-container';

jest.setTimeout(180_000);

class FailingEmbeddingGateway implements EmbeddingGateway {
  readonly modelKey = EMBEDDING_MODEL_KEY;
  dimensions(): number {
    return EMBEDDING_DIMENSIONS;
  }
  isAvailable(): boolean {
    return true;
  }
  circuitState(): CircuitState {
    return 'CLOSED';
  }
  embedText(): Promise<number[]> {
    return Promise.reject(new Error('embedding provider is down'));
  }
  embedBatch(): Promise<number[][]> {
    return Promise.reject(new Error('embedding provider is down'));
  }
}

describe('search fallback', () => {
  let database: OrderDatabase;
  let app: INestApplication;
  let http: Server;

  beforeAll(async () => {
    database = await startOrderDatabase();
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = database.url;
    process.env.ADMIN_TOKEN = 'test-admin-token';
    process.env.OPENAI_API_KEY = '';
    process.env.INDEX_ON_STARTUP = 'false';
    process.env.PORT = '0';
    const { AppModule } = await import('../../src/app.module');
    const { EMBEDDING_GATEWAY } = await import('../../src/infrastructure/ai/embedding/embedding.gateway');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EMBEDDING_GATEWAY)
      .useClass(FailingEmbeddingGateway)
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    http = app.getHttpServer() as Server;
  });

  beforeEach(async () => {
    await resetCatalog(database.pool);
  });

  afterAll(async () => {
    await app.close();
    await database.pool.end();
    await database.container.stop();
  });

  it('serves keyword results when the embedding provider fails', async () => {
    const response = await request(http)
      .post('/api/search/semantic')
      .send({ query: 'pour-over', limit: 5, interpret: false });
    expect(response.status).toBe(200);
    const body = response.body as { searchMode: string; fallbackReason: string; results: unknown[] };
    expect(body.searchMode).toBe('KEYWORD_FALLBACK');
    expect(body.fallbackReason).toBe('EMBEDDING_ERROR');
    expect(body.results.length).toBeGreaterThan(0);
  });
});
