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

test('trip service: getTripDetail refreshes fallback weather before returning the plan', async () => {
  const requestsMade: any[] = [];
  const unavailableWeather = {
    date: '2026-09-10',
    weatherType: 'unavailable',
    condition: '暂无预报或气候数据',
    sourceName: '系统'
  };
  const qweatherForecast = {
    date: '2026-09-10',
    weatherType: 'forecast',
    condition: '晴',
    tempMinC: 21,
    tempMaxC: 30,
    precipitationMm: 0,
    windScale: '1-2级',
    airQuality: null,
    sourceName: '和风天气',
    sourceUpdatedAt: '2026-09-02T08:00:00.000Z',
    confidenceNote: '官方多日天气预报'
  };

  Taro.getStorageSync = (() => ({
    token: 'mock_jwt_token',
    expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
    user: { id: 'u-1', nickname: null, avatarUrl: null }
  })) as any;

  Taro.request = (async (opts: any) => {
    requestsMade.push(opts);
    if (opts.url.endsWith('/trips/trip-weather') && opts.method === 'GET') {
      return {
        statusCode: 200,
        data: {
          data: {
            id: 'trip-weather',
            destinationName: '成都市',
            status: 'ready',
            currentVersion: 1,
            isOwner: true,
            planSnapshot: { weather: [unavailableWeather] }
          },
          requestId: 'req-detail'
        }
      };
    }

    if (opts.url.endsWith('/trips/trip-weather/refresh-weather') && opts.method === 'POST') {
      return {
        statusCode: 200,
        data: {
          data: {
            tripId: 'trip-weather',
            version: 2,
            planSnapshot: { weather: [qweatherForecast] },
            refreshed: true,
            weatherUpdatedCount: 1,
            notice: '已成功刷新 1 天的天气数据'
          },
          requestId: 'req-weather'
        }
      };
    }

    return { statusCode: 404, data: { error: { code: 'NOT_FOUND' } } };
  }) as any;

  const detail = await getTripDetail('trip-weather');

  assert.equal(requestsMade.length, 2);
  assert.equal(requestsMade[1].method, 'POST');
  assert.deepEqual(requestsMade[1].data, { expectedCurrentVersion: 1 });
  assert.equal(detail.currentVersion, 2);
  assert.equal(detail.planSnapshot?.weather[0].weatherType, 'forecast');
  assert.equal(detail.planSnapshot?.weather[0].sourceName, '和风天气');
});

test('trip service: toggleFavorite, deleteTrip and listUserTrips favorite query', async () => {
  const requestsMade: any[] = [];

  Taro.getStorageSync = (() => ({
    token: 'mock_jwt_token',
    expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
    user: { id: 'u-1', nickname: null, avatarUrl: null }
  })) as any;

  Taro.request = (async (opts: any) => {
    requestsMade.push(opts);

    if (opts.url.includes('/trips/trip-1/favorite') && opts.method === 'POST') {
      return {
        statusCode: 200,
        data: {
          data: { favorite: opts.data.favorite },
          requestId: 'req-fav'
        }
      };
    }

    if (opts.url.includes('/trips/trip-1') && opts.method === 'DELETE') {
      return {
        statusCode: 204,
        data: null
      };
    }

    if (opts.url.includes('/trips') && opts.method === 'GET') {
      return {
        statusCode: 200,
        data: {
          data: {
            items: [
              {
                id: 'trip-1',
                destinationName: '成都市',
                destinationAdcode: '510100',
                destinationCityCode: '028',
                destinationLocation: { latitude: 30.65, longitude: 104.06 },
                startDate: '2026-09-01',
                endDate: '2026-09-03',
                peopleCount: 2,
                preferences: ['food'],
                pace: 'normal',
                transportPreference: 'public_transit',
                status: 'ready',
                currentVersion: 1,
                isFavorite: true,
                createdAt: '2026-08-31T00:00:00.000Z',
                updatedAt: '2026-08-31T00:00:00.000Z'
              }
            ],
            nextCursor: null
          },
          requestId: 'req-list'
        }
      };
    }

    return {
      statusCode: 400,
      data: {
        error: { code: 'BAD_REQUEST', message: 'Bad request' },
        requestId: 'req-err'
      }
    };
  }) as any;

  const { toggleFavorite, deleteTrip, listUserTrips } = await import('../src/services/trip.ts');

  const favResult = await toggleFavorite('trip-1', true);
  assert.equal(favResult.favorite, true);
  assert.equal(requestsMade[0].method, 'POST');
  assert.ok(requestsMade[0].url.endsWith('/trips/trip-1/favorite'));
  assert.deepEqual(requestsMade[0].data, { favorite: true });

  await deleteTrip('trip-1');
  assert.equal(requestsMade[1].method, 'DELETE');
  assert.ok(requestsMade[1].url.endsWith('/trips/trip-1'));

  const listResult = await listUserTrips({ favorite: true });
  assert.equal(listResult.items.length, 1);
  assert.equal(listResult.items[0].isFavorite, true);
  assert.ok(requestsMade[2].url.includes('favorite=true'));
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

test('trip service: regenerateDay sends POST to /trips/:id/regenerate-day', async () => {
  const requestsMade: any[] = [];

  Taro.getStorageSync = (() => ({
    token: 'mock_jwt_token',
    expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
    user: { id: 'u-1', nickname: null, avatarUrl: null }
  })) as any;

  Taro.request = (async (opts: any) => {
    requestsMade.push(opts);
    if (opts.url.includes('/trips/trip-123/regenerate-day') && opts.method === 'POST') {
      return {
        statusCode: 200,
        data: {
          data: {
            tripId: 'trip-123',
            version: 2,
            planSnapshot: { days: [] }
          },
          requestId: 'req-regen'
        }
      };
    }
    return { statusCode: 400, data: { error: { code: 'ERR' } } };
  }) as any;

  const { regenerateDay } = await import('../src/services/trip.ts');
  const res = await regenerateDay('trip-123', { dayIndex: 2, expectedCurrentVersion: 1 });

  assert.equal(res.tripId, 'trip-123');
  assert.equal(res.version, 2);
  assert.equal(requestsMade[0].method, 'POST');
  assert.ok(requestsMade[0].url.endsWith('/trips/trip-123/regenerate-day'));
  assert.deepEqual(requestsMade[0].data, { dayIndex: 2, expectedCurrentVersion: 1 });
});

test('trip service: replaceTripItem sends POST to /trips/:id/replace-item', async () => {
  const requestsMade: any[] = [];

  Taro.getStorageSync = (() => ({
    token: 'mock_jwt_token',
    expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
    user: { id: 'u-1', nickname: null, avatarUrl: null }
  })) as any;

  Taro.request = (async (opts: any) => {
    requestsMade.push(opts);
    if (opts.url.includes('/trips/trip-123/replace-item') && opts.method === 'POST') {
      return {
        statusCode: 200,
        data: {
          data: {
            tripId: 'trip-123',
            version: 2,
            planSnapshot: { days: [] },
            replacedItem: {
              clientId: 'item-101',
              type: 'attraction',
              poiId: 'poi-dufu',
              name: '杜甫草堂博物馆'
            }
          },
          requestId: 'req-replace'
        }
      };
    }
    return { statusCode: 400, data: { error: { code: 'ERR' } } };
  }) as any;

  const { replaceTripItem } = await import('../src/services/trip.ts');
  const res = await replaceTripItem('trip-123', {
    dayIndex: 1,
    itemClientId: 'item-101',
    expectedCurrentVersion: 1
  });

  assert.equal(res.tripId, 'trip-123');
  assert.equal(res.version, 2);
  assert.equal(res.replacedItem.name, '杜甫草堂博物馆');
  assert.equal(requestsMade[0].method, 'POST');
  assert.ok(requestsMade[0].url.endsWith('/trips/trip-123/replace-item'));
  assert.deepEqual(requestsMade[0].data, {
    dayIndex: 1,
    itemClientId: 'item-101',
    expectedCurrentVersion: 1
  });
});

test('trip service: adjustTrip sends POST to /trips/:id/adjust', async () => {
  const requestsMade: any[] = [];

  Taro.getStorageSync = (() => ({
    token: 'mock_jwt_token',
    expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
    user: { id: 'u-1', nickname: null, avatarUrl: null }
  })) as any;

  Taro.request = (async (opts: any) => {
    requestsMade.push(opts);
    if (opts.url.includes('/trips/trip-123/adjust') && opts.method === 'POST') {
      return {
        statusCode: 200,
        data: {
          data: {
            tripId: 'trip-123',
            version: 2,
            planSnapshot: { days: [] },
            appliedAction: 'optimize_day',
            summary: '已成功优化行程'
          },
          requestId: 'req-adjust'
        }
      };
    }
    return { statusCode: 400, data: { error: { code: 'ERR' } } };
  }) as any;

  const { adjustTrip } = await import('../src/services/trip.ts');
  const res = await adjustTrip('trip-123', {
    instruction: '第二天太累了想轻松点',
    expectedCurrentVersion: 1,
    targetDayIndex: 2
  });

  assert.equal(res.tripId, 'trip-123');
  assert.equal(res.version, 2);
  assert.equal(res.appliedAction, 'optimize_day');
  assert.equal(requestsMade[0].method, 'POST');
  assert.ok(requestsMade[0].url.endsWith('/trips/trip-123/adjust'));
  assert.deepEqual(requestsMade[0].data, {
    instruction: '第二天太累了想轻松点',
    expectedCurrentVersion: 1,
    targetDayIndex: 2
  });
});

test('trip service: refreshTripWeather sends POST to /trips/:id/refresh-weather', async () => {
  const requestsMade: any[] = [];

  Taro.getStorageSync = (() => ({
    token: 'mock_jwt_token',
    expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
    user: { id: 'u-1', nickname: null, avatarUrl: null }
  })) as any;

  Taro.request = (async (opts: any) => {
    requestsMade.push(opts);
    if (opts.url.includes('/trips/trip-123/refresh-weather') && opts.method === 'POST') {
      return {
        statusCode: 200,
        data: {
          data: {
            tripId: 'trip-123',
            version: 2,
            planSnapshot: { days: [] },
            refreshed: true,
            weatherUpdatedCount: 2,
            notice: '已成功刷新 2 天的天气数据'
          },
          requestId: 'req-weather-ref'
        }
      };
    }
    return { statusCode: 400, data: { error: { code: 'ERR' } } };
  }) as any;

  const { refreshTripWeather } = await import('../src/services/trip.ts');
  const res = await refreshTripWeather('trip-123', {
    expectedCurrentVersion: 1
  });

  assert.equal(res.tripId, 'trip-123');
  assert.equal(res.version, 2);
  assert.equal(res.refreshed, true);
  assert.equal(res.weatherUpdatedCount, 2);
  assert.equal(requestsMade[0].method, 'POST');
  assert.ok(requestsMade[0].url.endsWith('/trips/trip-123/refresh-weather'));
  assert.deepEqual(requestsMade[0].data, {
    expectedCurrentVersion: 1
  });
});



