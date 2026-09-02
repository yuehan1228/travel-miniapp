import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

test('health endpoints return the response envelope', async (t) => {
  const app = buildApp({}, { isReady: async () => undefined });
  t.after(() => app.close());

  for (const path of [
    '/health/live',
    '/health/ready',
    '/api/v1/health/live',
    '/api/v1/health/ready'
  ]) {
    const response = await app.inject({ method: 'GET', url: path });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().data.status, 'ok');
    assert.equal(typeof response.json().requestId, 'string');
  }
});

test('readiness reports database failure without exposing it', async (t) => {
  const app = buildApp({}, { isReady: async () => { throw new Error('connection refused'); } });
  t.after(() => app.close());

  const response = await app.inject({ method: 'GET', url: '/health/ready' });
  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.json().error, {
    code: 'DATABASE_UNAVAILABLE',
    message: 'Database unavailable'
  });
});

test('server starts and closes cleanly', async () => {
  const app = buildApp();
  await app.listen({ host: '127.0.0.1', port: 0 });
  assert.equal(app.server.listening, true);
  await app.close();
  assert.equal(app.server.listening, false);
});

test('missing or invalid server configuration fails safely', () => {
  assert.throws(() => loadConfig({}), /Missing required configuration: PORT/);
  assert.throws(
    () => loadConfig({ PORT: 'not-a-port', HOST: '127.0.0.1' }),
    /PORT must be an integer/
  );
  assert.throws(
    () => loadConfig({ PORT: '3000', HOST: '127.0.0.1' }),
    /Missing required configuration: DATABASE_URL/
  );
  assert.throws(
    () => loadConfig({ PORT: '3000', HOST: '127.0.0.1', DATABASE_URL: 'postgresql://localhost' }),
    /Missing required configuration: JWT_SECRET/
  );
});

test('weather config: defaults to the available 30-day forecast and validates overrides', () => {
  const baseEnv = {
    PORT: '3000',
    HOST: '127.0.0.1',
    DATABASE_URL: 'postgres://localhost/test',
    JWT_SECRET: 'a_very_long_jwt_secret_key_that_is_at_least_32_characters!'
  };

  assert.equal(loadConfig(baseEnv).qweatherForecastDays, 30);
  assert.equal(loadConfig({ ...baseEnv, QWEATHER_FORECAST_DAYS: '7' }).qweatherForecastDays, 7);
  assert.throws(
    () => loadConfig({ ...baseEnv, QWEATHER_FORECAST_DAYS: '8' }),
    /QWEATHER_FORECAST_DAYS must be one of 3, 7, 10, 15, or 30/
  );
});
