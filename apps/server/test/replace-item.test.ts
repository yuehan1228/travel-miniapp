import assert from 'node:assert/strict';
import test from 'node:test';
import crypto from 'node:crypto';
import { buildApp } from '../src/app.js';
import { signJwt } from '../src/modules/auth/jwt.js';
import { AppError } from '../src/errors.js';
import { runReplaceItemWorkflow } from '../src/worker/replace-item.workflow.js';
import { trips, tripVersions, tripDays, tripItems } from '../src/db/schema/trips.js';
import { StubLLMProvider } from '../src/providers/llm/llm-provider.js';
import { StubMapProvider } from '../src/providers/map/map-provider.js';
import type { TripPlan, TripItem, Poi, RouteLeg } from '@travel-miniapp/schemas';
import type { Database } from '../src/db/client.js';
import type { RouteProvider } from '../src/providers/route/route-provider.js';

const JWT_SECRET = 'replace_item_jwt_secret_32_bytes_test!!';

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
      summary: '第一天：成都市区三国文化体验',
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
          address: '武侯区武侯祠大街231号',
          location: { latitude: 30.6475, longitude: 104.0478 },
          estimatedCostCny: 50,
          costBasis: 'provider',
          businessHoursStatus: 'verified',
          transportToNext: {
            mode: 'public_transit',
            distanceMeters: 800,
            durationMinutes: 10,
            source: 'route_provider'
          },
          tips: ['建议提前线上预约门票']
        },
        {
          clientId: 'item-102',
          type: 'attraction',
          poiId: 'poi-jinli',
          name: '锦里古街',
          startTime: '11:45',
          endTime: '13:30',
          description: '体验西蜀民俗古街',
          recommendationReason: '毗邻武侯祠，特色小吃丰富',
          address: '武侯区武侯祠大街231号附1号',
          location: { latitude: 30.648, longitude: 104.0485 },
          estimatedCostCny: 60,
          costBasis: 'model_estimate',
          businessHoursStatus: 'verified',
          tips: ['品尝糖油果子与张飞牛肉']
        }
      ]
    },
    {
      dayIndex: 2,
      date: '2026-09-11',
      weatherDate: '2026-09-11',
      summary: '第二天：大熊猫繁育研究基地',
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
      summary: '第三天：青羊宫民俗体验',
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

const MOCK_REPLACEMENT_POI: Poi = {
  provider: 'amap',
  providerPoiId: 'poi-dufu',
  name: '杜甫草堂博物馆',
  category: 'museum',
  location: { latitude: 30.6603, longitude: 104.0289 },
  address: '青羊区草堂路28号',
  cityAdcode: '510100',
  cityName: '成都市',
  description: '唐代大诗人杜甫流寓成都时的故居',
  businessHours: '09:00-18:00',
  rating: 4.8,
  images: [],
  tags: ['历史古迹', '人文清幽']
};

const MOCK_GENERATED_REPLACED_ITEM: TripItem = {
  clientId: 'item-101',
  type: 'attraction',
  poiId: 'poi-dufu',
  name: '杜甫草堂博物馆',
  startTime: '09:00',
  endTime: '11:30',
  description: '漫步诗圣草堂园林',
  recommendationReason: '替换为环境清幽的诗歌文化胜地',
  costBasis: 'provider',
  businessHoursStatus: 'verified',
  tips: ['建议租借语音导览']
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
// TASK-053 Acceptance Criteria Tests
// ============================================================================

test('TASK-053: Acceptance Criterion 1: Replaces single POI with real candidate, preserves unaffected items/days, and recalculates adjacent routes', async () => {
  const { mockDb, store } = createMockDb();
  const tripId = 'trip-replace-success';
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
    planSnapshot: MOCK_3DAY_PLAN,
    promptVersion: '2026-08-31.v1',
    createdAt: new Date()
  });

  const day2HashBefore = crypto
    .createHash('sha256')
    .update(JSON.stringify(MOCK_3DAY_PLAN.days[1]))
    .digest('hex');
  const day3HashBefore = crypto
    .createHash('sha256')
    .update(JSON.stringify(MOCK_3DAY_PLAN.days[2]))
    .digest('hex');

  const stubLlm = new StubLLMProvider(() => MOCK_GENERATED_REPLACED_ITEM);
  const stubMap = new StubMapProvider(undefined, [MOCK_REPLACEMENT_POI]);

  let routeQueried = false;
  const mockRouteProvider: RouteProvider = {
    getRoute: async ({ origin, destination, mode }) => {
      routeQueried = true;
      return {
        mode,
        distanceMeters: 2500,
        durationMinutes: 18,
        source: 'route_provider'
      };
    }
  };

  const result = await runReplaceItemWorkflow(
    {
      tripId,
      dayIndex: 1,
      itemClientId: 'item-101',
      expectedCurrentVersion: 1,
      userId
    },
    {
      db: mockDb,
      llmProvider: stubLlm,
      mapProvider: stubMap,
      routeProvider: mockRouteProvider
    }
  );

  // Version upgraded
  assert.equal(result.version, 2);
  assert.equal(result.replacedItem.name, '杜甫草堂博物馆');
  assert.equal(result.replacedItem.poiId, 'poi-dufu');
  assert.equal(result.replacedItem.address, '青羊区草堂路28号');

  // Unaffected items in same day (item-102) remain unchanged in core attributes
  const day1Items = result.planSnapshot.days[0].items;
  assert.equal(day1Items.length, 2);
  assert.equal(day1Items[1].name, '锦里古街');
  assert.equal(day1Items[1].poiId, 'poi-jinli');

  // Adjacent route leg from new item to item-102 was recalculated
  assert.ok(day1Items[0].transportToNext);
  assert.equal(day1Items[0].transportToNext?.distanceMeters, 2500);
  assert.equal(day1Items[0].transportToNext?.durationMinutes, 18);
  assert.equal(routeQueried, true);

  // Unaffected Day 2 & Day 3 hashes MUST be 100% identical
  const day2HashAfter = crypto
    .createHash('sha256')
    .update(JSON.stringify(result.planSnapshot.days[1]))
    .digest('hex');
  const day3HashAfter = crypto
    .createHash('sha256')
    .update(JSON.stringify(result.planSnapshot.days[2]))
    .digest('hex');

  assert.equal(day2HashAfter, day2HashBefore, 'Day 2 content hash must be 100% identical');
  assert.equal(day3HashAfter, day3HashBefore, 'Day 3 content hash must be 100% identical');
});

test('TASK-053: Acceptance Criterion 2: Throws NO_CANDIDATE_POI when no candidate is available, does NOT invent fictitious names', async () => {
  const { mockDb, store } = createMockDb();
  const tripId = 'trip-no-candidate';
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

  const stubLlm = new StubLLMProvider(() => MOCK_GENERATED_REPLACED_ITEM);
  // Empty POI list returned from map provider
  const stubMap = new StubMapProvider(undefined, []);

  await assert.rejects(
    () =>
      runReplaceItemWorkflow(
        {
          tripId,
          dayIndex: 1,
          itemClientId: 'item-101',
          expectedCurrentVersion: 1,
          userId
        },
        {
          db: mockDb,
          llmProvider: stubLlm,
          mapProvider: stubMap
        }
      ),
    (err: any) => {
      assert.equal(err instanceof AppError, true);
      assert.equal(err.code, 'NO_CANDIDATE_POI');
      assert.equal(err.statusCode, 400);
      return true;
    }
  );
});

test('TASK-053: Acceptance Criterion 3: Business hours conflict / unknown status correctly mapped', async () => {
  const { mockDb, store } = createMockDb();
  const tripId = 'trip-biz-hours';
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

  // POI without business hours -> unknown status
  const poiNoHours: Poi = {
    provider: 'amap',
    providerPoiId: 'poi-unknown-hours',
    name: '望江楼公园',
    category: 'attraction',
    location: { latitude: 30.635, longitude: 104.095 },
    address: '武侯区望江路30号',
    cityAdcode: '510100',
    cityName: '成都市',
    description: '竹林幽雅的临江名胜',
    businessHours: null,
    rating: 4.6,
    images: [],
    tags: ['古迹', '公园']
  };

  const stubLlm = new StubLLMProvider(() => ({
    ...MOCK_GENERATED_REPLACED_ITEM,
    name: '望江楼公园',
    poiId: 'poi-unknown-hours',
    businessHoursStatus: 'conflict'
  }));
  const stubMap = new StubMapProvider(undefined, [poiNoHours]);

  const result = await runReplaceItemWorkflow(
    {
      tripId,
      dayIndex: 1,
      itemClientId: 'item-101',
      expectedCurrentVersion: 1,
      userId
    },
    {
      db: mockDb,
      llmProvider: stubLlm,
      mapProvider: stubMap
    }
  );

  assert.equal(result.replacedItem.name, '望江楼公园');
  assert.equal(result.replacedItem.businessHoursStatus, 'conflict');
});

test('TASK-053: Acceptance Criterion 4: Concurrency CAS protection and permission isolation', async () => {
  const { mockDb, store } = createMockDb();
  const tripId = 'trip-guards-cas';
  const ownerId = 'user-owner-001';
  const strangerId = 'user-stranger-002';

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

  const stubLlm = new StubLLMProvider(() => MOCK_GENERATED_REPLACED_ITEM);
  const stubMap = new StubMapProvider(undefined, [MOCK_REPLACEMENT_POI]);

  // 1. Stranger access denied -> 403 TRIP_FORBIDDEN
  await assert.rejects(
    () =>
      runReplaceItemWorkflow(
        { tripId, dayIndex: 1, itemClientId: 'item-101', expectedCurrentVersion: 1, userId: strangerId },
        { db: mockDb, llmProvider: stubLlm, mapProvider: stubMap }
      ),
    (err: any) => err.code === 'TRIP_FORBIDDEN' && err.statusCode === 403
  );

  // 2. Non-existent item -> 404 ITEM_NOT_FOUND
  await assert.rejects(
    () =>
      runReplaceItemWorkflow(
        { tripId, dayIndex: 1, itemClientId: 'item-non-existent', expectedCurrentVersion: 1, userId: ownerId },
        { db: mockDb, llmProvider: stubLlm, mapProvider: stubMap }
      ),
    (err: any) => err.code === 'ITEM_NOT_FOUND' && err.statusCode === 404
  );

  // 3. First replacement succeeds and increments version to 2
  const firstRes = await runReplaceItemWorkflow(
    { tripId, dayIndex: 1, itemClientId: 'item-101', expectedCurrentVersion: 1, userId: ownerId },
    { db: mockDb, llmProvider: stubLlm, mapProvider: stubMap }
  );
  assert.equal(firstRes.version, 2);

  // 4. Second concurrent call with stale version 1 -> 409 VERSION_CONFLICT
  await assert.rejects(
    () =>
      runReplaceItemWorkflow(
        { tripId, dayIndex: 1, itemClientId: 'item-101', expectedCurrentVersion: 1, userId: ownerId },
        { db: mockDb, llmProvider: stubLlm, mapProvider: stubMap }
      ),
    (err: any) => err.code === 'VERSION_CONFLICT' && err.statusCode === 409
  );
});

test('TASK-053: HTTP API POST /trips/:id/replace-item endpoint integration', async () => {
  const { database, store } = createMockDb();
  const tripId = 'trip-api-replace';
  const userId = 'user-api-202';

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

  const stubLlm = new StubLLMProvider(() => MOCK_GENERATED_REPLACED_ITEM);
  const stubMap = new StubMapProvider(undefined, [MOCK_REPLACEMENT_POI]);

  const app = buildApp(
    { logger: false },
    {
      database,
      llmProvider: stubLlm,
      mapProvider: stubMap,
      config: { jwtSecret: JWT_SECRET }
    }
  );

  const { token: userToken } = signJwt({ sub: userId, openid: 'wx-202' }, JWT_SECRET, 3600);
  const { token: strangerToken } = signJwt({ sub: 'user-stranger-99', openid: 'wx-999' }, JWT_SECRET, 3600);

  // 1. Unauthenticated -> 401
  const unauthRes = await app.inject({
    method: 'POST',
    url: `/api/v1/trips/${tripId}/replace-item`,
    payload: { dayIndex: 1, itemClientId: 'item-101' }
  });
  assert.equal(unauthRes.statusCode, 401);

  // 2. Stranger -> 403
  const strangerRes = await app.inject({
    method: 'POST',
    url: `/api/v1/trips/${tripId}/replace-item`,
    headers: { authorization: `Bearer ${strangerToken}` },
    payload: { dayIndex: 1, itemClientId: 'item-101' }
  });
  assert.equal(strangerRes.statusCode, 403);
  assert.equal(JSON.parse(strangerRes.body).error.code, 'TRIP_FORBIDDEN');

  // 3. Authorized Owner -> 200 { data: { tripId, version: 2, planSnapshot, replacedItem } }
  const okRes = await app.inject({
    method: 'POST',
    url: `/api/v1/trips/${tripId}/replace-item`,
    headers: { authorization: `Bearer ${userToken}` },
    payload: { dayIndex: 1, itemClientId: 'item-101', expectedCurrentVersion: 1 }
  });
  assert.equal(okRes.statusCode, 200);
  const okBody = JSON.parse(okRes.body);
  assert.equal(okBody.data.version, 2);
  assert.equal(okBody.data.tripId, tripId);
  assert.equal(okBody.data.replacedItem.name, '杜甫草堂博物馆');
  assert.equal(okBody.data.planSnapshot.days[0].items[0].name, '杜甫草堂博物馆');
});
