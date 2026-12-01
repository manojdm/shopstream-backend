import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { sql, type SQL } from 'drizzle-orm';
import { DatabaseModule, DRIZZLE, type Db } from '../infrastructure/database/database.module';
import { COMPLEMENT_RULES } from '../infrastructure/database/seed/complement-rules.data';
import { PRODUCTS } from '../infrastructure/database/seed/products.data';
import { complementRules, products } from '../infrastructure/database/schema';

@Module({ imports: [DatabaseModule] })
class SeedModule {}

async function main(): Promise<void> {
  if (PRODUCTS.length !== 37 || COMPLEMENT_RULES.length !== 14) {
    throw new Error(
      `expected 37 products and 14 rules, got ${PRODUCTS.length} and ${COMPLEMENT_RULES.length}`,
    );
  }

  const app = await NestFactory.createApplicationContext(SeedModule, { logger: ['error', 'warn'] });
  try {
    const db = app.get<Db>(DRIZZLE);
    await db.transaction(async (tx) => {
      await tx
        .insert(products)
        .values(PRODUCTS)
        .onConflictDoUpdate({
          target: products.id,
          set: {
            sku: excluded(products.sku),
            name: excluded(products.name),
            shortDescription: excluded(products.shortDescription),
            description: excluded(products.description),
            category: excluded(products.category),
            priceCents: excluded(products.priceCents),
            currency: excluded(products.currency),
            stockLevel: excluded(products.stockLevel),
            tags: excluded(products.tags),
            attributes: excluded(products.attributes),
            imageUrl: excluded(products.imageUrl),
            status: excluded(products.status),
            version: excluded(products.version),
            updatedAt: sql`now()`,
          },
        });
      await tx.delete(complementRules);
      await tx.insert(complementRules).values(COMPLEMENT_RULES);
    });
    console.log('seeded 37 products, 14 rules');
  } finally {
    await app.close();
  }
}

function excluded(column: { name: string }): SQL {
  return sql.raw(`excluded."${column.name}"`);
}

void main();
