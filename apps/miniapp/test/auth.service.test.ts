(globalThis as any).ENABLE_INNER_HTML = false;
(globalThis as any).ENABLE_ADJACENT_HTML = false;
(globalThis as any).ENABLE_SIZE_APIS = false;
(globalThis as any).ENABLE_TEMPLATE_CONTENT = false;
(globalThis as any).ENABLE_CLONE_NODE = false;
(globalThis as any).ENABLE_CONTAINS = false;
(globalThis as any).ENABLE_MUTATION_OBSERVER = false;

import assert from 'node:assert/strict';
import test from 'node:test';
import Taro from '@tarojs/taro';

// In Node environment, mock Taro storage and API on Taro instance
const storage = new Map<string, any>();

Taro.getStorageSync = (key: string) => storage.get(key) ?? null;
Taro.setStorageSync = (key: string, val: any) => storage.set(key, val);
Taro.removeStorageSync = (key: string) => storage.delete(key);
Taro.login = (async () => ({ code: 'mock_wx_code', errMsg: 'login:ok' })) as any;
Taro.request = (async (opts: any) => ({
  statusCode: 200,
  data: {
    data: {
      token: 'mock_jwt_token',
      expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
      user: { id: 'u-1', nickname: null, avatarUrl: null }
    },
    requestId: 'req-1'
  }
})) as any;

test('session: store, get, expiry validation and clear', async () => {
  const {
    clearSession,
    getSession,
    getValidToken,
    isSessionValid,
    setSession
  } = await import('../src/services/auth.ts');

  storage.clear();

  assert.equal(getSession(), null);
  assert.equal(getValidToken(), null);

  const futureExpiry = new Date(Date.now() + 3600 * 1000).toISOString();
  const sampleSession = {
    token: 'jwt_sample_token',
    expiresAt: futureExpiry,
    user: { id: 'user-001', nickname: 'Tester', avatarUrl: null }
  };

  setSession(sampleSession);
  assert.deepEqual(getSession(), sampleSession);
  assert.equal(getValidToken(), 'jwt_sample_token');
  assert.equal(isSessionValid(sampleSession), true);

  // Expired session
  const expiredSession = {
    token: 'jwt_expired_token',
    expiresAt: new Date(Date.now() - 1000).toISOString(),
    user: { id: 'user-001', nickname: null, avatarUrl: null }
  };
  assert.equal(isSessionValid(expiredSession), false);

  // Session expiring in 30s (< 60s buffer)
  const expiringSoon = {
    token: 'jwt_expiring_soon',
    expiresAt: new Date(Date.now() + 30 * 1000).toISOString(),
    user: { id: 'user-001', nickname: null, avatarUrl: null }
  };
  assert.equal(isSessionValid(expiringSoon), false);

  clearSession();
  assert.equal(getSession(), null);
  assert.equal(getValidToken(), null);
});

test('login: concurrent logins deduplicate to a single request', async () => {
  storage.clear();
  let loginCount = 0;

  Taro.login = (async () => {
    loginCount++;
    await new Promise((r) => setTimeout(r, 20));
    return { code: 'concurrent_wx_code', errMsg: 'login:ok' };
  }) as any;

  const { login } = await import('../src/services/auth.ts');

  // Trigger 3 concurrent logins
  const [token1, token2, token3] = await Promise.all([
    login(true),
    login(false),
    login(false)
  ]);

  assert.equal(token1, 'mock_jwt_token');
  assert.equal(token2, 'mock_jwt_token');
  assert.equal(token3, 'mock_jwt_token');
  assert.equal(loginCount, 1, 'Only one wx.login should have been triggered');
});

test('api: auto retries on 401 and unwraps error codes', async () => {
  storage.clear();
  let requestCount = 0;

  Taro.request = (async (options: any) => {
    requestCount++;
    if (options.url.endsWith('/auth/wechat/login')) {
      return {
        statusCode: 200,
        data: {
          data: {
            token: 'refreshed_token',
            expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
            user: { id: 'u-1', nickname: null, avatarUrl: null }
          },
          requestId: 'req-auth'
        }
      };
    }

    if (options.url.endsWith('/trips/draft') && requestCount === 1) {
      return {
        statusCode: 401,
        data: {
          error: { code: 'UNAUTHORIZED', message: 'Token expired' },
          requestId: 'req-401'
        }
      };
    }

    return {
      statusCode: 200,
      data: {
        data: { id: 'trip-123' },
        requestId: 'req-success'
      }
    };
  }) as any;

  const { request, ApiError } = await import('../src/services/api.ts');

  // First request fails with 401, then auto-refreshes token and retries successfully
  const res = await request<{ id: string }>({
    url: '/trips/draft',
    method: 'GET'
  });

  assert.equal(res.id, 'trip-123');

  // Test error unwrapping
  Taro.request = (async () => ({
    statusCode: 400,
    data: {
      error: { code: 'DESTINATION_NOT_FOUND', message: 'Unknown city' },
      requestId: 'req-err'
    }
  })) as any;

  await assert.rejects(
    () => request({ url: '/trips/draft', method: 'GET', skipAuth: true }),
    (err: any) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.code, 'DESTINATION_NOT_FOUND');
      assert.equal(err.statusCode, 400);
      assert.equal(err.message, 'Unknown city');
      return true;
    }
  );
});

