import { readFile } from 'node:fs/promises';
import pg from 'pg';

const url = process.env.DATABASE_URL ?? 'postgres://localhost/aiconnect_shop';
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  for (const file of ['schema.sql', 'seed.sql']) {
    await client.query(await readFile(new URL(`./${file}`, import.meta.url), 'utf8'));
  }
  const { rows } = await client.query('SELECT (SELECT count(*) FROM products) AS products, (SELECT count(*) FROM variants) AS variants, (SELECT count(*) FROM orders) AS orders');
  console.log('Database ready:', rows[0]);
} finally {
  await client.end();
}
