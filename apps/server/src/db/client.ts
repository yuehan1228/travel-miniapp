import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

export function createDatabase(connectionString: string) {
  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000
  });

  return {
    db: drizzle({ client: pool }),
    isReady: () => pool.query('select 1'),
    close: () => pool.end()
  };
}

export type Database = ReturnType<typeof createDatabase>;
