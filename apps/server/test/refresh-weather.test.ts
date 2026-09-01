import assert from 'node:assert/strict';
import test from 'node:test';
import crypto from 'node:crypto';
import { buildApp } from '../src/app.js';
import { signJwt } from '../src/modules/auth/jwt.js';
import { AppError } from '../src/errors.js';
import { runRefreshWeatherWorkflow } from '../src/worker/refresh-weather.workflow.js';
import { trips, tripVersions, tripDays, tripItems } from '../src/db/schema/trips.js';
import { StubWeatherProvider } from '../src/providers/weather/weather-provider.js';
import { WeatherService } from '../src/modules/weather/weather.service.js';
import type { TripPlan, WeatherInfo } from '@travel-miniapp/schemas';
import type { Database, DatabaseClient } from '../src/db/client.js';

const JWT_SECRET = 'refresh_weather_jwt_secret_32_bytes_test!!';

const MOCK_CLIMATE_PLAN: TripPlan = {
  schemaVersion: 1,
  destination: {
    name: '成都市',
    adcode: '510100',
    cityCode: '028',
    location: { latitude: 30.5728, longitude: 104.0668 }
  },
  startDate: '2026-10-01',
  endDate: '2026-10-02',
  peopleCount: 2,
  preferences: ['culture', 'food'],
  pace: 'normal',
  weather: [
    {
      date: '2026-10-01',
      weatherType: 'climate_reference',
      condition: '多云',
      tempMinC: 16,
      tempMaxC: 24,
      precipitationMm: 1,
      windScale: '1-2级',
      airQuality: null,
      sourceName: '历史气候参考',
      sourceUpdatedAt: '2026-09-01T08:00:00Z',
      confidenceNote: '远期行程采用历史常年气候参考'
    },
    {
      date: '2026-10-02',
      weatherType: 'climate_reference',
      condition: '阴',
      tempMinC: 15,
      tempMaxC: 23,
      precipitationMm: 2,
      windScale: '1-2级',
      airQuality: null,
      sourceName: '历史气候参考',
      sourceUpdatedAt: '2026-09-01T08:00:00Z',
      confidenceNote: '远期行程采用历史常年气候参考'
    }
  ],
  days: [
    {
      dayIndex: 1,
      date: '2026-10-01',
      weatherDate: '2026-10-01',
      summary: '成都市区文化初探',
      items: [
        {
          clientId: 'item-101',
          type: 'attraction',
          poiId: 'poi-wuhou',
          name: '成都武侯祠',
          startTime: '09:00',
          endTime: '11:30',
          description: '三国圣地',
          recommendationReason: '经典景点',
          tips: ['建议提前预约'],
          estimatedCostCny: 50,
          costBasis: 'provider',
          businessHoursStatus: 'verified',
          location: { latitude: 30.6425, longitude: 104.0489 }
        }
      ]
    },
    {
      dayIndex: 2,
      date: '2026-10-02',
      weatherDate: '2026-10-02',
      summary: '古镇漫步',
      items: [
        {
          clientId: 'item-201',
          type: 'attraction',
          poiId: 'poi-huanglongxi',
          name: '黄龙溪古镇',
          startTime: '09:30',
          endTime: '14:30',
          description: '千年水乡',
          recommendationReason: '悠闲漫步',
          tips: ['适合避暑'],
          estimatedCostCny: 0,
          costBasis: 'provider',
          businessHoursStatus: 'verified',
          location: { latitude: 30.3168, longitude: 103.9723 }
        }
      ]
    }
  ],
  accommodation: [],
  transportation: [],
  tips: ['注意保管随身物品'],
  budget: {
    totalEstimatedCny: 100,
    currency: 'CNY',
    categories: [{ category: '门票', estimatedCostCny: 100 }]
  },
  dataNotices: [
    {
      type: 'weather_climate_reference',
      title: '部分日期采用常年气候参考',
      message: '远期出行日期的天气信息基于历史常年气候参考值',
      affectedDates: ['2026-10-01', '2026-10-02']
    }
  ]
};

function extractValues(condition: any): any[] {
  if (!condition) return [];
  const values: any[] = [];
  const visited = new Set<any>();

  function traverse(node: any) {
    if (!node || typeof node !== 'object' || visited.has(node)) return;
    visited.add(node);
    if ('value' in node && typeof node.value !== 'function' && typeof node.value !== 'object') {
      values.push(node.value);
    }
    if (Array.isArray(node)) {
      for (const it of node) traverse(it);
    } else if (Array.isArray(node.queryChunks)) {
      for (const chunk of node.queryChunks) traverse(chunk);
    } else if (Array.isArray(node.conditions)) {
      for (const cond of node.conditions) traverse(cond);
    } else {
      if (node.left) traverse(node.left);
      if (node.right) traverse(node.right);
    }
  }

  traverse(condition);
  return values;
}

function createMockDb() {
  const store = {
    trips: new Map<string, any>(),
    tripVersions: new Map<string, any>(),
    tripDays: new Map<string, any>(),
    tripItems: new Map<string, any>()
  };

  let idCounter = 1;
  const nextId = (prefix: string) => `${prefix}-${idCounter++}`;

  const mockDb: any = {
    transaction: async (cb: (tx: any) => Promise<any>) => cb(mockDb),
    execute: async (_query: any) => {
      return { rowCount: 1 };
    },
    insert: (table: any) => ({
      values: (val: any) => {
        const doInsert = async () => {
          const records = Array.isArray(val) ? val : [val];
          const inserted: any[] = [];
          for (const item of records) {
            const id = item.id ?? nextId('rec');
            const record = {
              ...item,
              id,
              createdAt: item.createdAt ?? new Date(),
              updatedAt: item.updatedAt ?? new Date()
            };
            if ('version' in item && 'tripId' in item) {
              store.tripVersions.set(id, record);
            } else if ('dayIndex' in item && 'tripVersionId' in item) {
              store.tripDays.set(id, record);
            } else if ('sortOrder' in item && 'tripDayId' in item) {
              store.tripItems.set(id, record);
            } else if ('destinationName' in item) {
              store.trips.set(id, record);
            }
            inserted.push(record);
          }
          return inserted;
        };
        return { returning: doInsert };
      }
    }),
    select: (_cols?: any) => ({
      from: (table?: any) => ({
        where: (condition: any) => {
          const vals = extractValues(condition);
          let results: any[] = [];
          if (table === trips || table?.name === 'trips') {
            const tripId = vals.find((v) => typeof v === 'string' && v.startsWith('trip-'));
            const userId = vals.find((v) => typeof v === 'string' && (v.startsWith('user-') || v.startsWith('stranger-')));
            results = Array.from(store.trips.values()).filter((t) => {
              if (t.deletedAt) return false;
              if (tripId && t.id !== tripId) return false;
              if (userId && t.userId !== userId) return false;
              return true;
            });
          } else if (table === tripVersions || table?.name === 'trip_versions') {
            const tripId = vals.find((v) => typeof v === 'string' && v.startsWith('trip-'));
            const version = vals.find((v) => typeof v === 'number');
            results = Array.from(store.tripVersions.values()).filter((v) => {
              if (tripId && v.tripId !== tripId) return false;
              if (version !== undefined && v.version !== version) return false;
              return true;
            });
          } else if (table === tripDays || table?.name === 'trip_days') {
            results = Array.from(store.tripDays.values());
          } else if (table === tripItems || table?.name === 'trip_items') {
            results = Array.from(store.tripItems.values());
          }
          return {
            limit: async (lim: number) => results.slice(0, lim),
            orderBy: () => results.sort((a, b) => (a.version ?? 0) - (b.version ?? 0)),
            then: (resolve: any, reject?: any) => Promise.resolve(results).then(resolve, reject),
            execute: async () => results
          };
        }
      })
    }),
    update: (table: any) => ({
      set: (val: any) => ({
        where: (condition: any) => ({
          returning: async () => {
            const vals = extractValues(condition);
            const tripId = vals.find((v) => typeof v === 'string' && v.startsWith('trip-'));
            const trip = tripId ? store.trips.get(tripId) : null;
            if (trip) {
              const expectedVersion = vals.find((v) => typeof v === 'number');
              if (expectedVersion !== undefined && trip.currentVersion !== expectedVersion) {
                return [];
              }
              Object.assign(trip, val, { updatedAt: new Date() });
              return [trip];
            }
            return [];
          }
        })
      })
    }),
    delete: (_table: any) => ({
      where: (_cond: any) => ({
        execute: async () => {}
      })
    })
  };

  return { mockDb: mockDb as unknown as DatabaseClient, store };
}

function createMockWeatherRepo(initialCache: any[] = []) {
  const cache = [...initialCache];
  return {
    findFreshCache: async (provider: string, locKey: string, dates: string[], now: Date) => {
      return cache.filter(
        (c) =>
          c.provider === provider &&
          c.locationKey === locKey &&
          dates.includes(c.weatherDate) &&
          new Date(c.expiresAt) > now
      );
    },
    findStaleCache: async () => [],
    upsertWeatherCache: async (records: any[]) => {
      cache.push(...records);
    },
    findClimateNormal: async () => null,
    findClimateNormals: async () => []
  } as any;
}

test('runRefreshWeatherWorkflow: updates climate_reference to fresh forecast and increments CAS version', async () => {
  const { mockDb, store } = createMockDb();
  const tripId = 'trip-ref-1';
  const userId = 'user-001';

  store.trips.set(tripId, {
    id: tripId,
    userId,
    title: '成都2日游',
    destinationName: '成都市',
    status: 'ready',
    currentVersion: 1,
    deletedAt: null
  });

  store.tripVersions.set(`ver-${tripId}-1`, {
    id: `ver-${tripId}-1`,
    tripId,
    version: 1,
    planSnapshot: MOCK_CLIMATE_PLAN,
    promptVersion: '2026-08-31.v1',
    createdAt: new Date()
  });

  const freshForecastWeather: WeatherInfo[] = [
    {
      date: '2026-10-01',
      weatherType: 'forecast',
      condition: '晴',
      tempMinC: 18,
      tempMaxC: 27,
      precipitationMm: 0,
      windScale: '1级',
      airQuality: '优',
      sourceName: '和风天气',
      sourceUpdatedAt: new Date().toISOString(),
      confidenceNote: null
    },
    {
      date: '2026-10-02',
      weatherType: 'forecast',
      condition: '多云',
      tempMinC: 17,
      tempMaxC: 25,
      precipitationMm: 0,
      windScale: '1级',
      airQuality: '优',
      sourceName: '和风天气',
      sourceUpdatedAt: new Date().toISOString(),
      confidenceNote: null
    }
  ];

  const weatherProvider = new StubWeatherProvider(freshForecastWeather);
  const weatherRepo = createMockWeatherRepo();
  const weatherService = new WeatherService(weatherProvider, weatherRepo);

  const result = await runRefreshWeatherWorkflow(
    {
      tripId,
      expectedCurrentVersion: 1,
      userId
    },
    {
      db: mockDb,
      weatherService
    }
  );

  assert.equal(result.tripId, tripId);
  assert.equal(result.version, 2);
  assert.equal(result.refreshed, true);
  assert.equal(result.weatherUpdatedCount, 2);
  assert.equal(result.planSnapshot.weather[0].weatherType, 'forecast');
  assert.equal(result.planSnapshot.weather[0].condition, '晴');
  assert.equal(result.planSnapshot.weather[1].weatherType, 'forecast');
  assert.equal(result.planSnapshot.weather[1].condition, '多云');
  // Since both days are now forecast, climate_reference notice should be removed
  assert.equal(
    result.planSnapshot.dataNotices.some((n) => n.type === 'weather_climate_reference'),
    false
  );
});

test('runRefreshWeatherWorkflow: returns refreshed=false without version bump when weather is identical', async () => {
  const { mockDb, store } = createMockDb();
  const tripId = 'trip-ref-2';
  const userId = 'user-001';

  store.trips.set(tripId, {
    id: tripId,
    userId,
    title: '成都2日游',
    destinationName: '成都市',
    status: 'ready',
    currentVersion: 1,
    deletedAt: null
  });

  const latestForecast: WeatherInfo[] = [
    {
      date: '2026-10-01',
      weatherType: 'forecast',
      condition: '晴',
      tempMinC: 18,
      tempMaxC: 27,
      precipitationMm: 0,
      windScale: '1级',
      airQuality: '优',
      sourceName: '和风天气',
      sourceUpdatedAt: '2026-09-01T08:00:00Z',
      confidenceNote: null
    },
    {
      date: '2026-10-02',
      weatherType: 'forecast',
      condition: '多云',
      tempMinC: 17,
      tempMaxC: 25,
      precipitationMm: 0,
      windScale: '1级',
      airQuality: '优',
      sourceName: '和风天气',
      sourceUpdatedAt: '2026-09-01T08:00:00Z',
      confidenceNote: null
    }
  ];

  const planWithLatestForecast: TripPlan = {
    ...MOCK_CLIMATE_PLAN,
    weather: latestForecast,
    dataNotices: []
  };

  store.tripVersions.set(`ver-${tripId}-1`, {
    id: `ver-${tripId}-1`,
    tripId,
    version: 1,
    planSnapshot: planWithLatestForecast,
    promptVersion: '2026-08-31.v1',
    createdAt: new Date()
  });

  const weatherProvider = new StubWeatherProvider(latestForecast);
  const weatherRepo = createMockWeatherRepo();
  const weatherService = new WeatherService(weatherProvider, weatherRepo);

  const result = await runRefreshWeatherWorkflow(
    {
      tripId,
      expectedCurrentVersion: 1,
      userId
    },
    {
      db: mockDb,
      weatherService
    }
  );

  assert.equal(result.version, 1);
  assert.equal(result.refreshed, false);
  assert.equal(result.weatherUpdatedCount, 0);
  assert.match(result.notice, /已是最新/);
});

test('runRefreshWeatherWorkflow: rejects on version conflict (409)', async () => {
  const { mockDb, store } = createMockDb();
  const tripId = 'trip-ref-3';
  const userId = 'user-001';

  store.trips.set(tripId, {
    id: tripId,
    userId,
    title: '成都2日游',
    destinationName: '成都市',
    status: 'ready',
    currentVersion: 1,
    deletedAt: null
  });

  store.tripVersions.set(`ver-${tripId}-1`, {
    id: `ver-${tripId}-1`,
    tripId,
    version: 1,
    planSnapshot: MOCK_CLIMATE_PLAN,
    promptVersion: '2026-08-31.v1',
    createdAt: new Date()
  });

  const weatherProvider = new StubWeatherProvider();
  const weatherRepo = createMockWeatherRepo();
  const weatherService = new WeatherService(weatherProvider, weatherRepo);

  await assert.rejects(
    async () => {
      await runRefreshWeatherWorkflow(
        {
          tripId,
          expectedCurrentVersion: 99, // Stale version
          userId
        },
        {
          db: mockDb,
          weatherService
        }
      );
    },
    (err: any) => {
      assert.equal(err.statusCode, 409);
      assert.equal(err.code, 'VERSION_CONFLICT');
      return true;
    }
  );
});

test('runRefreshWeatherWorkflow: rejects unauthorized user (403)', async () => {
  const { mockDb, store } = createMockDb();
  const tripId = 'trip-ref-4';
  const userId = 'user-001';

  store.trips.set(tripId, {
    id: tripId,
    userId,
    title: '成都2日游',
    destinationName: '成都市',
    status: 'ready',
    currentVersion: 1,
    deletedAt: null
  });

  const weatherProvider = new StubWeatherProvider();
  const weatherRepo = createMockWeatherRepo();
  const weatherService = new WeatherService(weatherProvider, weatherRepo);

  await assert.rejects(
    async () => {
      await runRefreshWeatherWorkflow(
        {
          tripId,
          expectedCurrentVersion: 1,
          userId: 'stranger-user'
        },
        {
          db: mockDb,
          weatherService
        }
      );
    },
    (err: any) => {
      assert.equal(err.statusCode, 403);
      assert.equal(err.code, 'TRIP_FORBIDDEN');
      return true;
    }
  );
});

test('POST /api/v1/trips/:id/refresh-weather: endpoints returns 200 with updated snapshot', async () => {
  const { mockDb, store } = createMockDb();
  const tripId = 'trip-ref-5';
  const userId = 'user-001';

  store.trips.set(tripId, {
    id: tripId,
    userId,
    title: '成都2日游',
    destinationName: '成都市',
    status: 'ready',
    currentVersion: 1,
    deletedAt: null
  });

  store.tripVersions.set(`ver-${tripId}-1`, {
    id: `ver-${tripId}-1`,
    tripId,
    version: 1,
    planSnapshot: MOCK_CLIMATE_PLAN,
    promptVersion: '2026-08-31.v1',
    createdAt: new Date()
  });

  const freshWeather: WeatherInfo[] = [
    {
      date: '2026-10-01',
      weatherType: 'forecast',
      condition: '小雨',
      tempMinC: 17,
      tempMaxC: 22,
      precipitationMm: 6,
      windScale: '2级',
      airQuality: '优',
      sourceName: '和风天气',
      sourceUpdatedAt: new Date().toISOString(),
      confidenceNote: null
    },
    {
      date: '2026-10-02',
      weatherType: 'forecast',
      condition: '阴',
      tempMinC: 16,
      tempMaxC: 23,
      precipitationMm: 0,
      windScale: '1级',
      airQuality: '优',
      sourceName: '和风天气',
      sourceUpdatedAt: new Date().toISOString(),
      confidenceNote: null
    }
  ];

  const weatherProvider = new StubWeatherProvider(freshWeather);
  const weatherRepo = createMockWeatherRepo();
  const weatherService = new WeatherService(weatherProvider, weatherRepo);

  const database: any = {
    db: mockDb,
    isReady: async () => {},
    close: async () => {}
  };

  const app = buildApp(
    { logger: false },
    {
      database,
      weatherService,
      config: { jwtSecret: JWT_SECRET }
    }
  );

  const { token } = signJwt({ sub: userId, openid: 'wx-openid-001' }, JWT_SECRET, 3600);

  const res = await app.inject({
    method: 'POST',
    url: `/api/v1/trips/${tripId}/refresh-weather`,
    headers: {
      authorization: `Bearer ${token}`
    },
    payload: {
      expectedCurrentVersion: 1
    }
  });

  assert.equal(res.statusCode, 200);
  const body = JSON.parse(res.body);
  assert.equal(body.data.tripId, tripId);
  assert.equal(body.data.version, 2);
  assert.equal(body.data.refreshed, true);
  assert.equal(body.data.weatherUpdatedCount, 2);
  assert.equal(body.data.planSnapshot.weather[0].condition, '小雨');
});
