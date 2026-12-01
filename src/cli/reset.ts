import { Pool } from 'pg';
import { env } from '../config/env';

async function main(): Promise<void> {
  if (env.NODE_ENV === 'production') {
    console.error('refusing to reset the database when NODE_ENV=production');
    process.exit(1);
  }

  const pool = new Pool({ connectionString: env.DATABASE_URL, max: 1 });
  try {
    await pool.query(
      'DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE;',
    );
    console.log('reset public and drizzle schemas');
  } finally {
    await pool.end();
  }
}

void main();
