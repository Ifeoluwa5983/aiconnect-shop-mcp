import pg from 'pg';

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? 'postgres://localhost/aiconnect_shop',
  max: 10,
});

export type Queryable = Pick<pg.Pool, 'query' | 'connect'>;
