import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import { signJwt } from '../src/modules/auth/jwt.js';
import type { Database } from '../src/db/client.js';
import type { WechatProvider } from '../src/providers/wechat/wechat.provider.js';
import { loadConfig } from '../src/config.js';

function createMockDeps(jwtSecret: string, nodeEnv?: string) {
  const mockDbClient: any = {
    select: () => ({
      from: (table: any) => ({
        where: () => ({
          limit: async () => {
            if (table && table.requestedBy !== undefined) {
              return []; // No existing active generation job
            }
            return [{ id: 'trip-1', userId: 'u-sec-1', status: 'draft', destinationName: '成都市' }];
          }
        })
      })
    }),
    insert: () => ({
      values: () => ({
        onConflictDoUpdate: () => ({
          returning: async () => [{
            id: 'u-1',
            openid: 'test_openid',
            nickname: null,
            avatarUrl: null
          }]
        }),
        returning: async () => [{ id: 'job-1', tripId: 'trip-1', status: 'queued', createdAt: new Date() }]
      })
    }),
    update: () => ({
      set: () => ({
        where: () => ({
          returning: async () => [{ id: 'trip-1', status: 'generating' }]
        })
      })
    }),
    transaction: async (cb: any) => cb(mockDbClient)
  };

  const mockDb: Database = {
    db: mockDbClient,
    isReady: async () => {},
    close: async () => {}
  };

  const mockWechat: WechatProvider = {
    async code2Session(code: string) {
      return { openid: 'test_openid', sessionKey: 'test_key' };
    }
  };

  return {
    database: mockDb,
    wechatProvider: mockWechat,
    config: {
      jwtSecret,
      nodeEnv
    }
  };
}

test('Security & RateLimit: applies security headers on responses', async () => {
  const jwtSecret = 'test_secret_for_security_suite_must_be_32_chars!';
  const deps = createMockDeps(jwtSecret, 'production');
  const app = buildApp({}, deps);

  const res = await app.inject({
    method: 'GET',
    url: '/health/live'
  });

  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['x-frame-options'], 'DENY');
  assert.ok(res.headers['content-security-policy']);
  assert.ok(res.headers['strict-transport-security']);
});

test('Security: CORS headers are properly returned for allowed origins', async () => {
  const jwtSecret = 'test_secret_for_security_suite_must_be_32_chars!';
  const deps = createMockDeps(jwtSecret);
  const app = buildApp({}, deps);

  const res = await app.inject({
    method: 'OPTIONS',
    url: '/health/live',
    headers: {
      origin: 'https://servicewechat.com'
    }
  });

  assert.equal(res.statusCode, 204);
  assert.equal(res.headers['access-control-allow-origin'], 'https://servicewechat.com');
  assert.ok(res.headers['access-control-allow-methods']);
});

test('RateLimit: limits the real WeChat login route and ignores spoofed forwarded IPs', async () => {
  const jwtSecret = 'test_secret_for_security_suite_must_be_32_chars!';
  const deps = createMockDeps(jwtSecret);
  deps.config = {
    ...deps.config,
    rateLimitLoginMax: 3,
    rateLimitWindowMs: 60_000
  } as any;

  const app = buildApp({}, deps);

  for (let i = 0; i < 3; i++) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/wechat/login',
      headers: { 'x-forwarded-for': `192.168.1.${100 + i}` },
      payload: { code: 'test_code' }
    });
    assert.notEqual(res.statusCode, 429);
  }

  // A spoofed X-Forwarded-For value must not create a fresh bucket.
  const resExceeded = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/wechat/login',
    headers: { 'x-forwarded-for': '203.0.113.250' },
    payload: { code: 'test_code' }
  });
  assert.equal(resExceeded.statusCode, 429);
  const body = resExceeded.json();
  assert.equal(body.error.code, 'RATE_LIMIT_EXCEEDED');
  assert.ok(resExceeded.headers['retry-after']);

});

test('RateLimit: applies dedicated buckets to create, generate, weather and POI routes', async () => {
  const jwtSecret = 'test_secret_for_security_suite_must_be_32_chars!';
  const deps = createMockDeps(jwtSecret);
  deps.config = {
    ...deps.config,
    rateLimitGenerateMax: 1,
    rateLimitWeatherMax: 1,
    rateLimitPoiMax: 1,
    rateLimitGlobalMax: 100,
    rateLimitWindowMs: 60_000
  } as any;
  const app = buildApp({}, deps);
  const authorization = `Bearer ${signJwt({ sub: 'u-sec-1' }, jwtSecret, 3600).token}`;

  const cases = [
    { method: 'POST', url: '/api/v1/trips/trip-1/generate', allowedRequests: 1 },
    { method: 'GET', url: '/api/v1/weather', allowedRequests: 1 },
    { method: 'GET', url: '/api/v1/pois/search', allowedRequests: 1 },
    { method: 'POST', url: '/api/v1/trips', allowedRequests: 2 }
  ] as const;

  for (const route of cases) {
    for (let i = 0; i < route.allowedRequests; i++) {
      const response = await app.inject({
        method: route.method,
        url: route.url,
        headers: { authorization }
      });
      assert.notEqual(response.statusCode, 429, `${route.method} ${route.url} limited too early`);
    }

    const exceeded = await app.inject({
      method: route.method,
      url: route.url,
      headers: { authorization }
    });
    assert.equal(exceeded.statusCode, 429, `${route.method} ${route.url} was not limited`);
    assert.equal(exceeded.json().error.code, 'RATE_LIMIT_EXCEEDED');
    assert.ok(exceeded.headers['retry-after']);
  }
});

test('Security: handles malformed JSON and unexpected properties gracefully', async () => {
  const jwtSecret = 'test_secret_for_security_suite_must_be_32_chars!';
  const deps = createMockDeps(jwtSecret);
  const app = buildApp({}, deps);

  // 1. Malformed JSON payload
  const resMalformed = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/wechat/login',
    headers: { 'content-type': 'application/json' },
    payload: '{"code": "abc", broken json'
  });
  assert.equal(resMalformed.statusCode, 400);

  // 2. Unexpected properties rejected by TypeBox additionalProperties: false
  const token = signJwt({ sub: 'u-sec-1' }, jwtSecret, 3600).token;
  const resUnexpected = await app.inject({
    method: 'POST',
    url: '/api/v1/trips',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json'
    },
    payload: {
      destination: '成都市',
      startDate: '2026-09-10',
      endDate: '2026-09-12',
      peopleCount: 2,
      pace: 'normal',
      transportPreference: 'public_transit',
      unrecognizedField: 'malicious_payload'
    }
  });
  assert.equal(resUnexpected.statusCode, 400);

  // 3. Empty body with content-type: application/json must be accepted gracefully without 400 crash
  const resEmptyJsonBody = await app.inject({
    method: 'POST',
    url: '/api/v1/trips/trip-1/generate',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'content-length': '0'
    },
    payload: ''
  });
  assert.equal(resEmptyJsonBody.statusCode, 202);
});

test('Security: rejects JSON bodies larger than 64 KiB with a stable error code', async () => {
  const jwtSecret = 'test_secret_for_security_suite_must_be_32_chars!';
  const app = buildApp({}, createMockDeps(jwtSecret));

  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/wechat/login',
    payload: { code: 'x'.repeat(65 * 1024) }
  });

  assert.equal(response.statusCode, 413);
  assert.equal(response.json().error.code, 'PAYLOAD_TOO_LARGE');
});

test('Security: rejects invalid rate-limit configuration instead of silently disabling limits', () => {
  const baseEnv = {
    PORT: '3000',
    HOST: '127.0.0.1',
    DATABASE_URL: 'postgres://localhost/test',
    JWT_SECRET: 'test_secret_for_security_suite_must_be_32_chars!'
  };

  assert.throws(
    () => loadConfig({ ...baseEnv, RATE_LIMIT_LOGIN_MAX: 'not-a-number' }),
    /RATE_LIMIT_LOGIN_MAX must be a positive integer/
  );
  assert.throws(
    () => loadConfig({ ...baseEnv, RATE_LIMIT_WINDOW_MS: '0' }),
    /RATE_LIMIT_WINDOW_MS must be a positive integer/
  );
});
