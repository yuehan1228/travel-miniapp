import assert from 'node:assert/strict';
import test from 'node:test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { readMigrationFiles } from 'drizzle-orm/migrator';

function findRepoRoot(): string {
  let cur = process.cwd();
  while (cur !== path.dirname(cur)) {
    if (fs.existsSync(path.join(cur, 'pnpm-workspace.yaml'))) {
      return cur;
    }
    cur = path.dirname(cur);
  }
  return path.resolve(__dirname, '../../../../');
}

const REPO_ROOT = findRepoRoot();
const SERVER_DIR = path.join(REPO_ROOT, 'apps/server');

test('Database migrations: journal entries resolve to executable SQL files', () => {
  const migrations = readMigrationFiles({
    migrationsFolder: path.join(SERVER_DIR, 'drizzle')
  });

  assert.equal(migrations.length, 10);
  assert.ok(migrations.every((migration) => migration.sql.length > 0));
});

test('CI Configuration: .github/workflows/ci.yml integrity', () => {
  const ciPath = path.join(REPO_ROOT, '.github/workflows/ci.yml');
  assert.ok(fs.existsSync(ciPath), `CI workflow file must exist at ${ciPath}`);

  const content = fs.readFileSync(ciPath, 'utf8');

  // Verify critical workflow triggers and steps
  assert.ok(content.includes('push:'), 'CI must trigger on push');
  assert.ok(content.includes('pull_request:'), 'CI must trigger on pull_request');
  assert.ok(content.includes('pnpm/action-setup'), 'CI must install pnpm');
  assert.ok(content.includes('pnpm run typecheck'), 'CI must run typecheck');
  assert.ok(content.includes('pnpm run test'), 'CI must run test suites');
  assert.ok(content.includes('pnpm --filter @travel-miniapp/server run test:perf'), 'CI must run performance benchmark');
  assert.ok(content.includes('pnpm run build'), 'CI must build packages');
});

test('Dockerfile: Production multi-stage and security baseline', () => {
  const dockerfilePath = path.join(SERVER_DIR, 'Dockerfile');
  assert.ok(fs.existsSync(dockerfilePath), `Dockerfile must exist at ${dockerfilePath}`);

  const content = fs.readFileSync(dockerfilePath, 'utf8');

  // Verify multi-stage build
  assert.ok(content.includes('AS builder'), 'Dockerfile must use multi-stage builder');
  assert.ok(content.includes('AS runner'), 'Dockerfile must use multi-stage runner');

  // Security: non-root user
  assert.ok(content.includes('USER node'), 'Dockerfile must run as non-root user (node)');

  // Network & Port
  assert.ok(content.includes('EXPOSE 3000'), 'Dockerfile must expose port 3000');

  // Healthcheck definition
  assert.ok(content.includes('HEALTHCHECK'), 'Dockerfile must declare container HEALTHCHECK');
  assert.ok(content.includes('/api/v1/health/live'), 'HEALTHCHECK must probe /api/v1/health/live');

  // Entrypoint
  assert.ok(content.includes('CMD ["node", "dist/src/server.js"]'), 'Dockerfile must execute server.js');
});

test('Dockerignore: Prevents secret and artifact leakage', () => {
  const dockerignorePath = path.join(REPO_ROOT, '.dockerignore');
  assert.ok(fs.existsSync(dockerignorePath), `.dockerignore must exist at ${dockerignorePath}`);

  const content = fs.readFileSync(dockerignorePath, 'utf8');
  assert.ok(content.includes('.env'), 'Must ignore .env');
  assert.ok(content.includes('node_modules'), 'Must ignore local node_modules');
  assert.ok(content.includes('.git'), 'Must ignore .git metadata');
  assert.ok(content.includes('coverage'), 'Must ignore coverage reports');
});

test('Docker Compose: Staging orchestration specification', () => {
  const composePath = path.join(REPO_ROOT, 'docker-compose.yml');
  assert.ok(fs.existsSync(composePath), `docker-compose.yml must exist at ${composePath}`);

  const content = fs.readFileSync(composePath, 'utf8');
  assert.ok(content.includes('postgres:'), 'Must configure postgres service');
  assert.ok(content.includes('server:'), 'Must configure server service');
  assert.ok(content.includes('service_healthy'), 'Server must depend on postgres being healthy');
  assert.ok(content.includes('DATABASE_URL:'), 'Must inject DATABASE_URL');
  assert.ok(content.includes('JWT_SECRET:'), 'Must inject JWT_SECRET');
  assert.ok(content.includes('QWEATHER_API_HOST:'), 'Must inject QWEATHER_API_HOST');
  assert.ok(content.includes('QWEATHER_FORECAST_DAYS:'), 'Must inject QWEATHER_FORECAST_DAYS');
});

test('Deployment Documentation: docs/DEPLOYMENT.md completeness', () => {
  const deployDocPath = path.join(REPO_ROOT, 'docs/DEPLOYMENT.md');
  assert.ok(fs.existsSync(deployDocPath), `docs/DEPLOYMENT.md must exist at ${deployDocPath}`);

  const content = fs.readFileSync(deployDocPath, 'utf8');
  assert.ok(content.includes('PostgreSQL 16'), 'Must describe database requirement');
  assert.ok(content.includes('HEALTHCHECK'), 'Must document container health check');
  assert.ok(content.includes('db:migrate'), 'Must document migration command');
  assert.ok(content.includes('/api/v1/health/ready'), 'Must document readiness probe');
  assert.ok(content.includes('回滚'), 'Must document rollback procedure and boundaries');
  assert.ok(content.includes('pg_restore'), 'Must document disaster recovery snapshot restore');
});
