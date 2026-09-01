import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import { signJwt } from '../src/modules/auth/jwt.js';
import type { Database } from '../src/db/client.js';
import type { WechatProvider } from '../src/providers/wechat/wechat.provider.js';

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
          returning: async () => [{ id: 'u-1', openid: 'test_openid' }]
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

test('RateLimit: triggers HTTP 429 when threshold exceeded and isolates clients', async () => {
  const jwtSecret = 'test_secret_for_security_suite_must_be_32_chars!';
  const deps = createMockDeps(jwtSecret);
  deps.config = {
    ...deps.config,
    rateLimitLoginMax: 3,
    rateLimitWindowMs: 60_000
  } as any;

  const app = buildApp({}, deps);

  // Client 1 sends 4 requests
  const ip1 = '192.168.1.100';
  for (let i = 0; i < 3; i++) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'x-forwarded-for': ip1 },
      payload: { code: 'test_code' }
    });
    assert.notEqual(res.statusCode, 429);
  }

  // 4th request from Client 1 must be 429
  const resExceeded = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { 'x-forwarded-for': ip1 },
    payload: { code: 'test_code' }
  });
  assert.equal(resExceeded.statusCode, 429);
  const body = resExceeded.json();
  assert.equal(body.error.code, 'RATE_LIMIT_EXCEEDED');
  assert.ok(resExceeded.headers['retry-after']);

  // Client 2 with different IP should NOT be affected
  const ip2 = '192.168.1.101';
  const resClient2 = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { 'x-forwarded-for': ip2 },
    payload: { code: 'test_code' }
  });
  assert.notEqual(resClient2.statusCode, 429);
});

test('Security: handles malformed JSON and unexpected properties gracefully', async () => {
  const jwtSecret = 'test_secret_for_security_suite_must_be_32_chars!';
  const deps = createMockDeps(jwtSecret);
  const app = buildApp({}, deps);

  // 1. Malformed JSON payload
  const resMalformed = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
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

