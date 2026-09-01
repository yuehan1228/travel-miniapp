import assert from 'node:assert/strict';
import test from 'node:test';
import crypto from 'node:crypto';
import { buildApp } from '../src/app.js';
import { signJwt } from '../src/modules/auth/jwt.js';
import { AppError } from '../src/errors.js';
import { runRegenerateDayWorkflow } from '../src/worker/regenerate-day.workflow.js';
import { trips, tripVersions, tripDays, tripItems } from '../src/db/schema/trips.js';
import { StubLLMProvider } from '../src/providers/llm/llm-provider.js';
import { StubMapProvider } from '../src/providers/map/map-provider.js';
import type { TripPlan, TripDay, Poi } from '@travel-miniapp/schemas';
import type { Database } from '../src/db/client.js';

const JWT_SECRET = 'regenerate_day_jwt_secret_32_bytes_test!!';

const MOCK_3DAY_PLAN: TripPlan = {
  schemaVersion: 1,
  destination: {
    name: '成都市',
    adcode: '510100',
    cityCode: '028',
    location: { latitude: 30.5728, longitude: 104.0668 }
  },
  startDate: '2026-09-10',
  endDate: '2026-09-12',
  peopleCount: 2,
  preferences: ['culture', 'food'],
  pace: 'normal',
  weather: [
    {
      date: '2026-09-10',
      weatherType: 'forecast',
      condition: '多云',
      tempMinC: 20,
      tempMaxC: 28,
      precipitationMm: 0,
      windScale: '1-2级',
      airQuality: '优',
      sourceName: '和风天气',
      sourceUpdatedAt: '2026-09-01T08:00:00Z',
      confidenceNote: null
    },
    {
      date: '2026-09-11',
      weatherType: 'forecast',
      condition: '小雨',
      tempMinC: 19,
      tempMaxC: 25,
      precipitationMm: 5,
      windScale: '2级',
      airQuality: '优',
      sourceName: '和风天气',
      sourceUpdatedAt: '2026-09-01T08:00:00Z',
      confidenceNote: null
    },
    {
      date: '2026-09-12',
      weatherType: 'forecast',
      condition: '晴',
      tempMinC: 21,
      tempMaxC: 29,
      precipitationMm: 0,
      windScale: '1级',
      airQuality: '优',
      sourceName: '和风天气',
      sourceUpdatedAt: '2026-09-01T08:00:00Z',
      confidenceNote: null
    }
  ],
  accommodation: [
    {
      areaName: '春熙路/太古里商圈',
      recommendedReason: '核心商圈，交通极便利',
      targetCrowd: '偏好繁华与美食',
      transportNote: '地铁2/3号线交汇'
    }
  ],
  days: [
    {
      dayIndex: 1,
      date: '2026-09-10',
      weatherDate: '2026-09-10',
      summary: '第一天：成都市区三国文化与宽窄巷子体验',
      items: [
        {
          clientId: 'item-101',
          type: 'attraction',
          poiId: 'poi-wuhouci',
          name: '成都武侯祠博物馆',
          startTime: '09:00',
          endTime: '11:30',
          description: '感受三国蜀汉文化',
          recommendationReason: '成都历史地标',
          costBasis: 'provider',
          businessHoursStatus: 'verified',
          tips: ['建议提前线上预约门票']
        }
      ]
    },
    {
      dayIndex: 2,
      date: '2026-09-11',
      weatherDate: '2026-09-11',
      summary: '第二天（旧版本）：大熊猫繁育研究基地',
      items: [
        {
          clientId: 'item-201',
          type: 'attraction',
          poiId: 'poi-panda',
          name: '成都大熊猫繁育研究基地',
          startTime: '08:30',
          endTime: '12:00',
          description: '观赏国宝大熊猫',
          recommendationReason: '成都必去景点',
          costBasis: 'provider',
          businessHoursStatus: 'verified',
          tips: ['早晨大熊猫最活跃']
        }
      ]
    },
    {
      dayIndex: 3,
      date: '2026-09-12',
      weatherDate: '2026-09-12',
      summary: '第三天：青羊宫与锦里古街民俗体验',
      items: [
        {
          clientId: 'item-301',
          type: 'attraction',
          poiId: 'poi-qingyang',
          name: '青羊宫',
          startTime: '09:30',
          endTime: '11:30',
          description: '道教古建筑群',
          recommendationReason: '川西第一道观',
          costBasis: 'provider',
          businessHoursStatus: 'verified',
          tips: ['环境清静适合漫步']
        }
      ]
    }
  ],
  budget: {
    totalEstimatedCny: 1800,
    currency: 'CNY',
    perPersonEstimatedCny: 900,
    categories: [{ category: '景点门票', estimatedCostCny: 300 }]
  },
  transportation: [{ type: 'transit', title: '市内地铁出行', description: '天府通扫码乘车' }],
  tips: ['成都市内交通便利'],
  dataNotices: []
};

const MOCK_REGENERATED_DAY2: TripDay = {
  dayIndex: 2,
  date: '2026-09-11',
  weatherDate: '2026-09-11',
  summary: '第二天（雨天室内更新）：四川科技馆与成都博物馆漫游',
  items: [
    {
      clientId: 'item-2-1',
      type: 'attraction',
      poiId: 'poi-chengdumuseum',
      name: '成都博物馆',
      startTime: '09:30',
      endTime: '12:00',
      description: '天府之国通史与皮影木偶艺术',
      recommendationReason: '雨天适宜室内场馆，藏品丰富',
      costBasis: 'provider',
      businessHoursStatus: 'verified',
      tips: ['持身份证原件免费入馆']
    },
    {
      clientId: 'item-2-2',
      type: 'food',
      poiId: 'poi-food-tianfu',
      name: '天府广场美食汇',
      startTime: '12:15',
      endTime: '13:30',
      description: '品尝川西小吃',
      recommendationReason: '邻近博物馆，品类丰富',
      costBasis: 'provider',
      businessHoursStatus: 'verified',
      tips: ['推荐尝试钟水饺和龙抄手']
    }
  ]
};

const MOCK_CANDIDATE_POIS: Poi[] = [
  {
    provider: 'amap',
    providerPoiId: 'poi-chengdumuseum',
    name: '成都博物馆',
    category: 'museum',
    location: { latitude: 30.6574, longitude: 104.0658 },
    address: '青羊区小河街1号',
    cityAdcode: '510100',
    cityName: '成都市',
    description: '成都知名综合博物馆',
    businessHours: '09:00-17:00',
    rating: 4.8,
    images: [],
    tags: ['博物馆', '室内']
  },
  {
    provider: 'amap',
    providerPoiId: 'poi-food-tianfu',
    name: '天府广场美食汇',
    category: 'food',
    location: { latitude: 30.657, longitude: 104.066 },
    address: '青羊区人民南路一段',
    cityAdcode: '510100',
    cityName: '成都市',
    description: '川味特色美食街区',
    businessHours: '10:00-22:00',
    rating: 4.5,
    images: [],
    tags: ['美食', '川味']
  }
];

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
    select: (cols?: any) => ({
      from: (table?: any) => ({
        where: (condition: any) => {
          const vals = extractValues(condition);
          let results: any[] = [];
          if (table === trips || table?.name === 'trips') {
            const tripId = vals.find((v) => typeof v === 'string' && v.startsWith('trip-'));
            const userId = vals.find((v) => typeof v === 'string' && v.startsWith('user-'));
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
            then: (resolve: any, reject?: any) => Promise.resolve(results).then(resolve, reject)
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
    })
  };

  const database: Database = {
    db: mockDb as any,
    close: async () => {},
    isReady: async () => {}
  };

  return { database, store, mockDb };
}

// ============================================================================
// TASK-052 Acceptance Criteria Tests
// ============================================================================

test('TASK-052: Acceptance Criterion 1: Non-target days content hash remains 100% unchanged', async () => {
  const { mockDb, store } = createMockDb();
  const tripId = 'trip-regen-hash';
  const userId = 'user-001';

  store.trips.set(tripId, {
    id: tripId,
    userId,
    destinationName: '成都市',
    destinationAdcode: '510100',
    destinationCityCode: '028',
    startDate: '2026-09-10',
    endDate: '2026-09-12',
    peopleCount: 2,
    preferences: ['culture', 'food'],
    pace: 'normal',
    transportPreference: 'public_transit',
    status: 'ready',
    currentVersion: 1,
    deletedAt: null
  });

  store.tripVersions.set(`ver-${tripId}-1`, {
    id: `ver-${tripId}-1`,
    tripId,
    version: 1,
    sourceVersion: null,
    changeType: 'initial',
    planSnapshot: MOCK_3DAY_PLAN,
    promptVersion: '2026-08-31.v1',
    createdAt: new Date('2026-09-01T08:00:00Z')
  });

  const day1HashBefore = crypto
    .createHash('sha256')
    .update(JSON.stringify(MOCK_3DAY_PLAN.days[0]))
    .digest('hex');
  const day3HashBefore = crypto
    .createHash('sha256')
    .update(JSON.stringify(MOCK_3DAY_PLAN.days[2]))
    .digest('hex');

  const stubLlm = new StubLLMProvider(() => MOCK_REGENERATED_DAY2);
  const stubMap = new StubMapProvider(undefined, MOCK_CANDIDATE_POIS);

  const result = await runRegenerateDayWorkflow(
    {
      tripId,
      dayIndex: 2,
      expectedCurrentVersion: 1,
      userId
    },
    {
      db: mockDb,
      llmProvider: stubLlm,
      mapProvider: stubMap
    }
  );

  assert.equal(result.version, 2, 'New version must be 2');

  const day1HashAfter = crypto
    .createHash('sha256')
    .update(JSON.stringify(result.planSnapshot.days[0]))
    .digest('hex');
  const day3HashAfter = crypto
    .createHash('sha256')
    .update(JSON.stringify(result.planSnapshot.days[2]))
    .digest('hex');

  // Acceptance Criterion 1: Hashes of Day 1 and Day 3 MUST be identical
  assert.equal(day1HashAfter, day1HashBefore, 'Day 1 content hash must be 100% identical');
  assert.equal(day3HashAfter, day3HashBefore, 'Day 3 content hash must be 100% identical');

  // Day 2 must be updated
  assert.notEqual(result.planSnapshot.days[1].summary, MOCK_3DAY_PLAN.days[1].summary);
  assert.equal(result.planSnapshot.days[1].summary, '第二天（雨天室内更新）：四川科技馆与成都博物馆漫游');
});

test('TASK-052: Acceptance Criterion 2: Concurrency & CAS protection against overwrite', async () => {
  const { mockDb, store } = createMockDb();
  const tripId = 'trip-regen-cas';
  const userId = 'user-001';

  store.trips.set(tripId, {
    id: tripId,
    userId,
    destinationName: '成都市',
    destinationAdcode: '510100',
    destinationCityCode: '028',
    startDate: '2026-09-10',
    endDate: '2026-09-12',
    peopleCount: 2,
    preferences: ['culture'],
    pace: 'normal',
    transportPreference: 'public_transit',
    status: 'ready',
    currentVersion: 1,
    deletedAt: null
  });

  store.tripVersions.set(`ver-${tripId}-1`, {
    id: `ver-${tripId}-1`,
    tripId,
    version: 1,
    planSnapshot: MOCK_3DAY_PLAN,
    promptVersion: '2026-08-31.v1',
    createdAt: new Date()
  });

  const stubLlm = new StubLLMProvider(() => MOCK_REGENERATED_DAY2);
  const stubMap = new StubMapProvider(undefined, MOCK_CANDIDATE_POIS);

  // 1. Session A regenerates Day 2 -> Success, increments version to 2
  const resA = await runRegenerateDayWorkflow(
    { tripId, dayIndex: 2, expectedCurrentVersion: 1, userId },
    { db: mockDb, llmProvider: stubLlm, mapProvider: stubMap }
  );
  assert.equal(resA.version, 2);

  // 2. Session B attempts to regenerate Day 2 based on stale version 1 -> Throws VERSION_CONFLICT 409
  await assert.rejects(
    () =>
      runRegenerateDayWorkflow(
        { tripId, dayIndex: 2, expectedCurrentVersion: 1, userId },
        { db: mockDb, llmProvider: stubLlm, mapProvider: stubMap }
      ),
    (err: any) => {
      assert.equal(err instanceof AppError, true);
      assert.equal(err.code, 'VERSION_CONFLICT');
      assert.equal(err.statusCode, 409);
      return true;
    }
  );
});

test('TASK-052: Acceptance Criterion 3: Permissions, boundary checks & invalid input handling', async () => {
  const { mockDb, store } = createMockDb();
  const tripId = 'trip-regen-guards';
  const ownerId = 'user-owner';
  const strangerId = 'user-stranger';

  store.trips.set(tripId, {
    id: tripId,
    userId: ownerId,
    destinationName: '成都市',
    destinationAdcode: '510100',
    destinationCityCode: '028',
    startDate: '2026-09-10',
    endDate: '2026-09-12',
    peopleCount: 2,
    preferences: ['culture'],
    pace: 'normal',
    transportPreference: 'public_transit',
    status: 'ready',
    currentVersion: 1,
    deletedAt: null
  });

  store.tripVersions.set(`ver-${tripId}-1`, {
    id: `ver-${tripId}-1`,
    tripId,
    version: 1,
    planSnapshot: MOCK_3DAY_PLAN,
    promptVersion: '2026-08-31.v1',
    createdAt: new Date()
  });

  const stubLlm = new StubLLMProvider(() => MOCK_REGENERATED_DAY2);
  const stubMap = new StubMapProvider(undefined, MOCK_CANDIDATE_POIS);

  // 1. Stranger access denied -> 403 TRIP_FORBIDDEN
  await assert.rejects(
    () =>
      runRegenerateDayWorkflow(
        { tripId, dayIndex: 1, expectedCurrentVersion: 1, userId: strangerId },
        { db: mockDb, llmProvider: stubLlm, mapProvider: stubMap }
      ),
    (err: any) => err.code === 'TRIP_FORBIDDEN' && err.statusCode === 403
  );

  // 2. Out of bounds dayIndex -> 400 DAY_NOT_FOUND
  await assert.rejects(
    () =>
      runRegenerateDayWorkflow(
        { tripId, dayIndex: 99, expectedCurrentVersion: 1, userId: ownerId },
        { db: mockDb, llmProvider: stubLlm, mapProvider: stubMap }
      ),
    (err: any) => err.code === 'DAY_NOT_FOUND' && err.statusCode === 400
  );
});

test('TASK-052: HTTP API POST /trips/:id/regenerate-day endpoint integration', async () => {
  const { database, store } = createMockDb();
  const tripId = 'trip-api-regen';
  const userId = 'user-api-101';

  store.trips.set(tripId, {
    id: tripId,
    userId,
    destinationName: '成都市',
    destinationAdcode: '510100',
    destinationCityCode: '028',
    startDate: '2026-09-10',
    endDate: '2026-09-12',
    peopleCount: 2,
    preferences: ['culture'],
    pace: 'normal',
    transportPreference: 'public_transit',
    status: 'ready',
    currentVersion: 1,
    deletedAt: null
  });

  store.tripVersions.set(`ver-${tripId}-1`, {
    id: `ver-${tripId}-1`,
    tripId,
    version: 1,
    planSnapshot: MOCK_3DAY_PLAN,
    promptVersion: '2026-08-31.v1',
    createdAt: new Date()
  });

  const stubLlm = new StubLLMProvider(() => MOCK_REGENERATED_DAY2);
  const stubMap = new StubMapProvider(undefined, MOCK_CANDIDATE_POIS);

  const app = buildApp(
    { logger: false },
    {
      database,
      llmProvider: stubLlm,
      mapProvider: stubMap,
      config: { jwtSecret: JWT_SECRET }
    }
  );

  const { token: userToken } = signJwt({ sub: userId, openid: 'wx-101' }, JWT_SECRET, 3600);
  const { token: strangerToken } = signJwt({ sub: 'user-stranger', openid: 'wx-999' }, JWT_SECRET, 3600);

  // 1. Unauthenticated -> 401
  const unauthRes = await app.inject({
    method: 'POST',
    url: `/api/v1/trips/${tripId}/regenerate-day`,
    payload: { dayIndex: 2 }
  });
  assert.equal(unauthRes.statusCode, 401);

  // 2. Stranger -> 403
  const strangerRes = await app.inject({
    method: 'POST',
    url: `/api/v1/trips/${tripId}/regenerate-day`,
    headers: { authorization: `Bearer ${strangerToken}` },
    payload: { dayIndex: 2 }
  });
  assert.equal(strangerRes.statusCode, 403);
  assert.equal(JSON.parse(strangerRes.body).error.code, 'TRIP_FORBIDDEN');

  // 3. Authorized Owner -> 200 { data: { tripId, version: 2, planSnapshot } }
  const okRes = await app.inject({
    method: 'POST',
    url: `/api/v1/trips/${tripId}/regenerate-day`,
    headers: { authorization: `Bearer ${userToken}` },
    payload: { dayIndex: 2, expectedCurrentVersion: 1 }
  });
  assert.equal(okRes.statusCode, 200);
  const okBody = JSON.parse(okRes.body);
  assert.equal(okBody.data.version, 2);
  assert.equal(okBody.data.tripId, tripId);
  assert.equal(okBody.data.planSnapshot.days[1].summary, '第二天（雨天室内更新）：四川科技馆与成都博物馆漫游');
});
