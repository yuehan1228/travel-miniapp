import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import { AppError } from '../src/errors.js';
import { createAuthHook } from '../src/modules/auth/auth.plugin.js';
import { signJwt, verifyJwt } from '../src/modules/auth/jwt.js';
import type { WechatProvider } from '../src/providers/wechat/wechat.provider.js';

const TEST_SECRET = 'test_jwt_secret_must_be_long_enough_for_security';

test('jwt: signs and verifies tokens correctly', () => {
  const { token, expiresAt } = signJwt({ sub: 'user-123', role: 'user' }, TEST_SECRET, 3600);
  assert.ok(token);
  assert.ok(expiresAt instanceof Date);

  const payload = verifyJwt(token, TEST_SECRET);
  assert.equal(payload.sub, 'user-123');
  assert.equal(payload.role, 'user');
  assert.ok(typeof payload.exp === 'number');
  assert.ok(typeof payload.iat === 'number');
});

test('jwt: rejects tampered or expired tokens', () => {
  const { token } = signJwt({ sub: 'user-123' }, TEST_SECRET, 3600);

  // Tampered payload
  const parts = token.split('.');
  const tampered = `${parts[0]}.${Buffer.from(JSON.stringify({ sub: 'admin', exp: Date.now() + 10000 })).toString('base64url')}.${parts[2]}`;
  assert.throws(() => verifyJwt(tampered, TEST_SECRET), (err: any) => {
    assert.equal(err.code, 'UNAUTHORIZED');
    return true;
  });

  // Invalid signature with different secret
  assert.throws(() => verifyJwt(token, 'different_secret'), (err: any) => {
    assert.equal(err.code, 'UNAUTHORIZED');
    return true;
  });

  // Malformed structure
  assert.throws(() => verifyJwt('invalid-token', TEST_SECRET), (err: any) => {
    assert.equal(err.code, 'UNAUTHORIZED');
    return true;
  });

  // Expired token
  const expired = signJwt({ sub: 'user-123' }, TEST_SECRET, -10);
  assert.throws(() => verifyJwt(expired.token, TEST_SECRET), (err: any) => {
    assert.equal(err.code, 'TOKEN_EXPIRED');
    return true;
  });
});

test('auth api: login flow with stub WechatProvider', async (t) => {
  const usersStore = new Map<string, any>();

  const mockDb = {
    insert: () => ({
      values: (val: any) => ({
        onConflictDoUpdate: () => ({
          returning: async () => {
            const existing = usersStore.get(val.openid);
            if (existing) {
              const updated = {
                ...existing,
                lastLoginAt: val.lastLoginAt,
                updatedAt: val.updatedAt
              };
              usersStore.set(val.openid, updated);
              return [updated];
            }
            const created = {
              id: 'a0000000-0000-0000-0000-000000000001',
              openid: val.openid,
              unionid: val.unionid,
              nickname: null,
              avatarUrl: null,
              lastLoginAt: val.lastLoginAt,
              createdAt: val.createdAt,
              updatedAt: val.updatedAt
            };
            usersStore.set(val.openid, created);
            return [created];
          }
        })
      })
    })
  } as any;

  const stubWechatProvider: WechatProvider = {
    code2Session: async (code: string) => {
      if (code === 'valid_code') {
        return { openid: 'wx_openid_123', unionid: 'wx_unionid_123' };
      }
      if (code === 'invalid_code') {
        throw new AppError('AUTH_CODE_INVALID', 400, 'Invalid wechat authorization code');
      }
      throw new AppError('WECHAT_UNAVAILABLE', 502, 'Wechat service unavailable');
    }
  };

  const app = buildApp(
    {},
    {
      database: { db: mockDb, isReady: async () => undefined, close: async () => undefined },
      wechatProvider: stubWechatProvider,
      config: { jwtSecret: TEST_SECRET, jwtExpiresInSeconds: 3600 }
    }
  );

  t.after(() => app.close());

  // 1. Successful login
  const successRes = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/wechat/login',
    payload: { code: 'valid_code' }
  });

  assert.equal(successRes.statusCode, 200);
  const successBody = successRes.json();
  assert.ok(successBody.data.token);
  assert.ok(successBody.data.expiresAt);
  assert.equal(successBody.data.user.id, 'a0000000-0000-0000-0000-000000000001');
  assert.equal(typeof successBody.requestId, 'string');

  // Verify issued token works
  const verified = verifyJwt(successBody.data.token, TEST_SECRET);
  assert.equal(verified.sub, 'a0000000-0000-0000-0000-000000000001');

  // 2. Repeated login reuses user
  const secondLoginRes = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/wechat/login',
    payload: { code: 'valid_code' }
  });
  assert.equal(secondLoginRes.statusCode, 200);
  assert.equal(secondLoginRes.json().data.user.id, 'a0000000-0000-0000-0000-000000000001');

  // 3. Invalid code -> 400 AUTH_CODE_INVALID
  const invalidCodeRes = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/wechat/login',
    payload: { code: 'invalid_code' }
  });
  assert.equal(invalidCodeRes.statusCode, 400);
  assert.deepEqual(invalidCodeRes.json().error, {
    code: 'AUTH_CODE_INVALID',
    message: 'Invalid wechat authorization code'
  });

  // 4. Schema validation failure (empty code) -> 400 VALIDATION_ERROR
  const emptyBodyRes = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/wechat/login',
    payload: { code: '' }
  });
  assert.equal(emptyBodyRes.statusCode, 400);
  assert.equal(emptyBodyRes.json().error.code, 'VALIDATION_ERROR');

  // 5. Upstream wechat failure -> 502 WECHAT_UNAVAILABLE
  const upstreamFailRes = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/wechat/login',
    payload: { code: 'upstream_error' }
  });
  assert.equal(upstreamFailRes.statusCode, 502);
  assert.deepEqual(upstreamFailRes.json().error, {
    code: 'WECHAT_UNAVAILABLE',
    message: 'Wechat service unavailable'
  });
});

test('auth hook: protects routes with Bearer JWT', async (t) => {
  const app = buildApp();
  const authenticate = createAuthHook(TEST_SECRET);

  app.get('/api/v1/protected', { preHandler: authenticate }, async (req) => {
    return { data: { userId: req.user?.id }, requestId: req.id };
  });

  t.after(() => app.close());

  // 1. Missing header -> 401
  const noHeader = await app.inject({ method: 'GET', url: '/api/v1/protected' });
  assert.equal(noHeader.statusCode, 401);
  assert.equal(noHeader.json().error.code, 'UNAUTHORIZED');

  // 2. Invalid auth scheme -> 401
  const basicAuth = await app.inject({
    method: 'GET',
    url: '/api/v1/protected',
    headers: { authorization: 'Basic 12345' }
  });
  assert.equal(basicAuth.statusCode, 401);
  assert.equal(basicAuth.json().error.code, 'UNAUTHORIZED');

  // 3. Expired token -> 401 TOKEN_EXPIRED
  const expired = signJwt({ sub: 'user-expired' }, TEST_SECRET, -1);
  const expiredRes = await app.inject({
    method: 'GET',
    url: '/api/v1/protected',
    headers: { authorization: `Bearer ${expired.token}` }
  });
  assert.equal(expiredRes.statusCode, 401);
  assert.equal(expiredRes.json().error.code, 'TOKEN_EXPIRED');

  // 4. Valid token -> 200 and passes user
  const valid = signJwt({ sub: 'user-valid' }, TEST_SECRET, 3600);
  const validRes = await app.inject({
    method: 'GET',
    url: '/api/v1/protected',
    headers: { authorization: `Bearer ${valid.token}` }
  });
  assert.equal(validRes.statusCode, 200);
  assert.equal(validRes.json().data.userId, 'user-valid');
});

