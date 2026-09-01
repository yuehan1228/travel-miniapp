import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import path from 'node:path';
import * as fs from 'node:fs';

async function runMigrate() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required to run migrations');
  }

  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();

  const db = drizzle(client);
  
  // Find drizzle folder: either ../../../drizzle or ./drizzle
  let migrationsFolder = path.resolve(__dirname, '../../../drizzle');
  if (!fs.existsSync(path.join(migrationsFolder, 'meta/_journal.json'))) {
    migrationsFolder = path.resolve(process.cwd(), 'drizzle');
  }

  console.log(`Running migrations from ${migrationsFolder}...`);
  await migrate(db, { migrationsFolder });
  console.log('Migrations completed successfully.');

  await client.end();
}

runMigrate().catch((err) => {
  console.error('Migration failed:', err);
  process.exitCode = 1;
});

