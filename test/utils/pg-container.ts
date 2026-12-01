import path from 'path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PRODUCTS } from '../../src/infrastructure/database/seed/products.data';
import { products } from '../../src/infrastructure/database/schema';

export interface OrderDatabase {
  container: StartedPostgreSqlContainer;
  pool: Pool;
  url: string;
}

export async function startOrderDatabase(): Promise<OrderDatabase> {
  const container = await new PostgreSqlContainer('pgvector/pgvector:pg17')
    .withDatabase('shopstream')
    .withUsername('shopstream')
    .withPassword('shopstream')
    .start();
  const url = container.getConnectionUri();
  const pool = new Pool({ connectionString: url, max: 5 });
  const db = drizzle(pool);
  await migrate(db, { migrationsFolder: path.join(__dirname, '../../drizzle') });
  await db.insert(products).values(PRODUCTS);
  return { container, pool, url };
}

export async function resetCatalog(pool: Pool): Promise<void> {
  await pool.query('truncate table orders restart identity cascade');
  for (const product of PRODUCTS) {
    await pool.query(
      'update products set stock_level = $2, status = $3, price_cents = $4, updated_at = now() where id = $1',
      [product.id, product.stockLevel, product.status ?? 'ACTIVE', product.priceCents],
    );
  }
}
