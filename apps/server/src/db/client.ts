import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.js';

export function createDatabase(connectionString: string) {
  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000
  });

  return {
    db: drizzle({ client: pool, schema }),
    isReady: async () => {
      await pool.query('select 1');
    },
    close: () => pool.end()
  };
}

export type Database = ReturnType<typeof createDatabase>;
export type DatabaseClient = Database['db'];
