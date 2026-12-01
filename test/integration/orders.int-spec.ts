import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'http';
import request from 'supertest';
import { resetCatalog, startOrderDatabase, type OrderDatabase } from '../utils/pg-container';

jest.setTimeout(180_000);

interface StockRow {
  stock_level: number;
  status: string;
}

interface OrderBody {
  orderNumber: string;
  lines: { name: string; unitPriceCents: number; currentProduct: { price: number } | null }[];
}

interface ProblemBody {
  code: string;
  lines?: { productId: string; available: number }[];
}

describe('orders', () => {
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
    const { FakeEmbeddingGateway } =
      await import('../../src/infrastructure/ai/embedding/fake-embedding.gateway');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EMBEDDING_GATEWAY)
      .useClass(FakeEmbeddingGateway)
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

  it('lets exactly five of twenty buyers take the last units', async () => {
    await database.pool.query("update products set stock_level = 5, status = 'ACTIVE' where id = 'PRD-023'");
    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        request(http)
          .post('/api/orders')
          .send({
            customerEmail: `buyer${index}@example.com`,
            lines: [{ productId: 'PRD-023', quantity: 1 }],
          }),
      ),
    );
    const placed = responses.filter((response) => response.status === 201);
    const rejected = responses.filter((response) => response.status === 409);
    expect(placed).toHaveLength(5);
    expect(rejected).toHaveLength(15);
    expect(rejected.every((response) => (response.body as ProblemBody).code === 'INSUFFICIENT_STOCK')).toBe(
      true,
    );
    const stock = await readStock('PRD-023');
    expect(stock.stock_level).toBe(0);
    expect(stock.status).toBe('OUT_OF_STOCK');
  });

  it('rolls back a valid line when another line is short', async () => {
    const before = await readStock('PRD-001');
    const response = await request(http)
      .post('/api/orders')
      .send({
        customerEmail: 'partial@example.com',
        lines: [
          { productId: 'PRD-001', quantity: 1 },
          { productId: 'PRD-023', quantity: 50 },
        ],
      });
    expect(response.status).toBe(409);
    expect((response.body as ProblemBody).code).toBe('INSUFFICIENT_STOCK');
    expect((response.body as ProblemBody).lines?.[0]?.available).toBe(3);
    const after = await readStock('PRD-001');
    expect(after.stock_level).toBe(before.stock_level);
    const count = await database.pool.query<{ count: number }>('select count(*)::int as count from orders');
    expect(count.rows[0]?.count).toBe(0);
  });

  it('keeps the price from the moment stock was taken', async () => {
    const placed = await request(http)
      .post('/api/orders')
      .send({ customerEmail: 'price@example.com', lines: [{ productId: 'PRD-005', quantity: 1 }] });
    expect(placed.status).toBe(201);
    const body = placed.body as OrderBody;
    const snapshot = body.lines[0]?.unitPriceCents;
    expect(snapshot).toBe(4999);
    await database.pool.query('update products set price_cents = 1000 where id = $1', ['PRD-005']);
    const loaded = await request(http)
      .get(`/api/orders/${body.orderNumber}`)
      .query({ customerEmail: 'price@example.com' });
    expect(loaded.status).toBe(200);
    const order = loaded.body as OrderBody;
    expect(order.lines[0]?.unitPriceCents).toBe(4999);
    expect(order.lines[0]?.currentProduct?.price).toBe(10);
  });

  it('replays the same idempotency key and rejects a different body', async () => {
    const key = '11111111-1111-1111-1111-111111111111';
    const payload = { customerEmail: 'ana@example.com', lines: [{ productId: 'PRD-001', quantity: 1 }] };
    const first = await request(http).post('/api/orders').set('Idempotency-Key', key).send(payload);
    expect(first.status).toBe(201);
    const second = await request(http).post('/api/orders').set('Idempotency-Key', key).send(payload);
    expect(second.status).toBe(200);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect((second.body as OrderBody).orderNumber).toBe((first.body as OrderBody).orderNumber);
    const count = await database.pool.query<{ count: number }>(
      "select count(*)::int as count from orders where customer_email = 'ana@example.com'",
    );
    expect(count.rows[0]?.count).toBe(1);
    const reused = await request(http)
      .post('/api/orders')
      .set('Idempotency-Key', key)
      .send({ customerEmail: 'ana@example.com', lines: [{ productId: 'PRD-007', quantity: 1 }] });
    expect(reused.status).toBe(422);
    expect((reused.body as ProblemBody).code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('places one order when two requests share an idempotency key', async () => {
    const key = '22222222-2222-2222-2222-222222222222';
    const payload = { customerEmail: 'race@example.com', lines: [{ productId: 'PRD-007', quantity: 1 }] };
    const [left, right] = await Promise.all([
      request(http).post('/api/orders').set('Idempotency-Key', key).send(payload),
      request(http).post('/api/orders').set('Idempotency-Key', key).send(payload),
    ]);
    expect([left.status, right.status].sort()).toEqual([200, 201]);
    expect((left.body as OrderBody).orderNumber).toBe((right.body as OrderBody).orderNumber);
    const count = await database.pool.query<{ count: number }>(
      "select count(*)::int as count from orders where customer_email = 'race@example.com'",
    );
    expect(count.rows[0]?.count).toBe(1);
    const stock = await readStock('PRD-007');
    expect(stock.stock_level).toBe(17);
  });

  it('restocks on cancel and ignores a second cancel', async () => {
    const before = await readStock('PRD-004');
    const placed = await request(http)
      .post('/api/orders')
      .send({ customerEmail: 'cancel@example.com', lines: [{ productId: 'PRD-004', quantity: 1 }] });
    expect(placed.status).toBe(201);
    const orderNumber = (placed.body as OrderBody).orderNumber;
    const taken = await readStock('PRD-004');
    expect(taken.stock_level).toBe(before.stock_level - 1);
    const cancelled = await request(http)
      .post(`/api/orders/${orderNumber}/cancel`)
      .send({ customerEmail: 'cancel@example.com', reason: 'changed my mind' });
    expect(cancelled.status).toBe(200);
    expect((cancelled.body as { status: string }).status).toBe('CANCELLED');
    const restored = await readStock('PRD-004');
    expect(restored.stock_level).toBe(before.stock_level);
    expect(restored.status).toBe('ACTIVE');
    const again = await request(http)
      .post(`/api/orders/${orderNumber}/cancel`)
      .send({ customerEmail: 'cancel@example.com' });
    expect(again.status).toBe(200);
    expect((await readStock('PRD-004')).stock_level).toBe(before.stock_level);
  });

  async function readStock(id: string): Promise<StockRow> {
    const result = await database.pool.query<StockRow>(
      'select stock_level, status from products where id = $1',
      [id],
    );
    const row = result.rows[0];
    if (!row) throw new Error(`missing product ${id}`);
    return row;
  }
});
