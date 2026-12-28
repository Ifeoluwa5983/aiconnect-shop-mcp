import { readFile } from 'node:fs/promises';
import pg from 'pg';

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://localhost/aiconnect_shop_test';

export async function freshDatabase(): Promise<pg.Pool> {
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 5 });
  for (const file of ['schema.sql', 'seed.sql']) {
    await pool.query(await readFile(new URL(`../db/${file}`, import.meta.url), 'utf8'));
  }
  return pool;
}
