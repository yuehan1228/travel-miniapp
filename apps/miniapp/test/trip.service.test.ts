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
import type { CreateTripInput } from '@travel-miniapp/schemas';
import { ApiError } from '../src/services/api.ts';
import { createTripDraft, formatApiError, getTripDetail } from '../src/services/trip.ts';

test('trip service: createTripDraft and getTripDetail', async () => {
  const requestsMade: any[] = [];

  Taro.getStorageSync = (() => ({
    token: 'mock_jwt_token',
    expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
    user: { id: 'u-1', nickname: null, avatarUrl: null }
  })) as any;

  Taro.request = (async (opts: any) => {
    requestsMade.push(opts);
    if (opts.url.endsWith('/trips') && opts.method === 'POST') {
      return {
        statusCode: 200,
        data: {
          data: {
            id: 'trip-abc-123',
            destinationName: opts.data.destination,
            startDate: opts.data.startDate,
            endDate: opts.data.endDate,
            peopleCount: opts.data.peopleCount,
            status: 'draft'
          },
          requestId: 'req-create'
        }
      };
    }

    if (opts.url.includes('/trips/trip-abc-123') && opts.method === 'GET') {
      return {
        statusCode: 200,
        data: {
          data: {
            id: 'trip-abc-123',
            destinationName: '成都市',
            startDate: '2026-09-01',
            endDate: '2026-09-03',
            peopleCount: 2,
            pace: 'normal',
            transportPreference: 'public_transit',
            status: 'draft',
            currentVersion: null,
            days: []
          },
          requestId: 'req-get'
        }
      };
    }

    return {
      statusCode: 404,
      data: {
        error: { code: 'TRIP_NOT_FOUND', message: 'Trip not found' },
        requestId: 'req-404'
      }
    };
  }) as any;

  const input: CreateTripInput = {
    destination: '成都市',
    startDate: '2026-09-01',
    endDate: '2026-09-03',
    peopleCount: 2,
    preferences: ['food'],
    pace: 'normal',
    transportPreference: 'public_transit'
  };

  const draft = await createTripDraft(input);
  assert.equal(draft.id, 'trip-abc-123');
  assert.equal(draft.destinationName, '成都市');
  assert.equal(requestsMade[0].method, 'POST');
  assert.equal(requestsMade[0].data.destination, '成都市');

  const detail = await getTripDetail('trip-abc-123');
  assert.equal(detail.id, 'trip-abc-123');
  assert.equal(detail.destinationName, '成都市');
  assert.equal(detail.status, 'draft');

  await assert.rejects(
    () => getTripDetail('non-existent-id'),
    (err: any) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.code, 'TRIP_NOT_FOUND');
      assert.equal(err.statusCode, 404);
      return true;
    }
  );
});

test('trip service: formatApiError maps known business and http errors', () => {
  // Known business codes
  assert.equal(
    formatApiError(new ApiError('DATE_IN_PAST', 400, 'past date')),
    '出发日期不能早于今天'
  );
  assert.equal(
    formatApiError(new ApiError('TRIP_TOO_LONG', 400, 'too long')),
    '行程规划最多支持10天'
  );
  assert.equal(
    formatApiError(new ApiError('VALIDATION_ERROR', 400, 'validation failed')),
    '输入信息有误，请检查后重试'
  );
  assert.equal(
    formatApiError(new ApiError('TRIP_NOT_FOUND', 404, 'not found')),
    '攻略不存在或已被删除'
  );
  assert.equal(
    formatApiError(new ApiError('FORBIDDEN', 403, 'forbidden')),
    '暂无权限查看此攻略'
  );
  assert.equal(
    formatApiError(new ApiError('CONFLICT_GENERATING', 409, 'generating')),
    '攻略正在生成中，请稍后再试'
  );

  // Status code fallbacks
  assert.equal(
    formatApiError(new ApiError('CUSTOM_NOT_FOUND', 404, 'Request failed')),
    '攻略不存在或已被删除'
  );
  assert.equal(
    formatApiError(new ApiError('UNKNOWN_FORBIDDEN', 403, 'Request failed')),
    '暂无权限查看此攻略'
  );

  // Custom API message
  assert.equal(
    formatApiError(new ApiError('CUSTOM_ERR', 400, '自定义错误描述')),
    '自定义错误描述'
  );

  // Native Error & Fallback
  assert.equal(formatApiError(new Error('网络超时')), '网络超时');
  assert.equal(formatApiError(null), '系统繁忙，请稍后重试');
  assert.equal(formatApiError(undefined), '系统繁忙，请稍后重试');
});
