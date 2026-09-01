import assert from 'node:assert/strict';
import test from 'node:test';
import crypto from 'node:crypto';
import { buildApp } from '../src/app.js';
import { signJwt } from '../src/modules/auth/jwt.js';
import { AppError } from '../src/errors.js';
import { runAdjustTripWorkflow } from '../src/worker/adjust-trip.workflow.js';
import { classifyAdjustIntent } from '../src/modules/ai/adjust-intent.js';
import { trips, tripVersions, tripDays, tripItems } from '../src/db/schema/trips.js';
import { StubLLMProvider } from '../src/providers/llm/llm-provider.js';
import { StubMapProvider } from '../src/providers/map/map-provider.js';
import type { TripPlan, TripDay, TripItem, Poi, RouteLeg } from '@travel-miniapp/schemas';
import type { Database } from '../src/db/client.js';
import type { RouteProvider } from '../src/providers/route/route-provider.js';

const JWT_SECRET = 'adjust_trip_jwt_secret_32_bytes_test!!';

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

const MOCK_REPLACED_ITEM: TripItem = {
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

const MOCK_REGENERATED_DAY2: TripDay = {
  dayIndex: 2,
  date: '2026-09-11',
  weatherDate: '2026-09-11',
  summary: '第二天（轻松优化版）：成都博物馆与太古里休闲漫步',
  items: [
    {
      clientId: 'item-201-opt',
      type: 'attraction',
      poiId: 'poi-chengdubowuguan',
      name: '成都博物馆',
      startTime: '10:00',
      endTime: '12:30',
      description: '全方位了解天府之国通史',
      recommendationReason: '室内场馆，放慢节奏避雨休闲',
      costBasis: 'provider',
      businessHoursStatus: 'verified',
      tips: ['无需门票但需提前预约']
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
// TASK-054 Acceptance Criteria Tests
// ============================================================================

test('TASK-054: Acceptance Criterion 1: Natural language intent classification maps to finite supported actions', async () => {
  // Test Intent Classifier with various realistic instructions
  const stubLlmDay = new StubLLMProvider(() => ({
    action: 'optimize_day',
    targetDayIndex: 2,
    modifiedRequirements: '放慢节奏，减少步行'
  }));

  const dayIntent = await classifyAdjustIntent(stubLlmDay, {
    destinationName: '成都市',
    daysSummary: [
      { dayIndex: 1, date: '2026-09-10', items: [{ clientId: 'i-1', name: '武侯祠', type: 'attraction' }] },
      { dayIndex: 2, date: '2026-09-11', items: [{ clientId: 'i-2', name: '大熊猫基地', type: 'attraction' }] }
    ],
    userInstruction: '第二天太累了，想轻松一点减少步行'
  });
  assert.equal(dayIntent.action, 'optimize_day');
  assert.equal(dayIntent.targetDayIndex, 2);

  const stubLlmReplace = new StubLLMProvider(() => ({
    action: 'replace_item',
    targetDayIndex: 1,
    targetItemNameOrId: '成都武侯祠博物馆',
    modifiedRequirements: '换成杜甫草堂'
  }));

  const replaceIntent = await classifyAdjustIntent(stubLlmReplace, {
    destinationName: '成都市',
    daysSummary: [
      { dayIndex: 1, date: '2026-09-10', items: [{ clientId: 'i-1', name: '成都武侯祠博物馆', type: 'attraction' }] }
    ],
    userInstruction: '把第一天的武侯祠换掉'
  });
  assert.equal(replaceIntent.action, 'replace_item');
  assert.equal(replaceIntent.targetItemNameOrId, '成都武侯祠博物馆');

  const stubLlmUnsupported = new StubLLMProvider(() => ({
    action: 'unsupported',
    explanation: '当前不支持预订机票或火车票'
  }));

  const unsupportedIntent = await classifyAdjustIntent(stubLlmUnsupported, {
    destinationName: '成都市',
    daysSummary: [],
    userInstruction: '帮我订明天早上的机票'
  });
  assert.equal(unsupportedIntent.action, 'unsupported');
  assert.ok(unsupportedIntent.explanation?.includes('不支持'));
});

test('TASK-054: Acceptance Criterion 2 & 3: Unsupported intent is rejected cleanly; Day optimization creates new version and preserves other day hashes', async () => {
  const { mockDb, store } = createMockDb();
  const tripId = 'trip-adjust-opt';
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

  // 1. Unsupported command -> throws UNSUPPORTED_ADJUSTMENT 400
  const stubLlmUnsupported = new StubLLMProvider(() => ({
    action: 'unsupported',
    explanation: '当前不支持修改目的地为其他城市'
  }));
  const stubMap = new StubMapProvider();

  await assert.rejects(
    () =>
      runAdjustTripWorkflow(
        {
          tripId,
          instruction: '改成去三亚玩5天',
          expectedCurrentVersion: 1,
          userId
        },
        { db: mockDb, llmProvider: stubLlmUnsupported, mapProvider: stubMap }
      ),
    (err: any) => {
      assert.equal(err instanceof AppError, true);
      assert.equal(err.code, 'UNSUPPORTED_ADJUSTMENT');
      assert.equal(err.statusCode, 400);
      assert.ok(err.message.includes('不支持'));
      return true;
    }
  );

  // 2. Day optimization: Day 2 is adjusted, Day 1 & Day 3 hashes MUST be 100% identical!
  const day1HashBefore = crypto
    .createHash('sha256')
    .update(JSON.stringify(MOCK_3DAY_PLAN.days[0]))
    .digest('hex');
  const day3HashBefore = crypto
    .createHash('sha256')
    .update(JSON.stringify(MOCK_3DAY_PLAN.days[2]))
    .digest('hex');

  // Stub LLM: returns intent on first call, returns generated day on second call
  let callCount = 0;
  const stubLlmOpt = new StubLLMProvider((req) => {
    callCount++;
    if (callCount === 1) {
      return {
        action: 'optimize_day',
        targetDayIndex: 2,
        modifiedRequirements: '放慢节奏，减少步行'
      };
    }
    return MOCK_REGENERATED_DAY2;
  });

  const poiChengduBowuguan: Poi = {
    provider: 'amap',
    providerPoiId: 'poi-chengdubowuguan',
    name: '成都博物馆',
    category: 'museum',
    location: { latitude: 30.658, longitude: 104.065 },
    address: '青羊区小河街1号',
    cityAdcode: '510100',
    cityName: '成都市',
    description: '综合性博物馆',
    businessHours: '09:00-17:00',
    rating: 4.8,
    images: [],
    tags: ['博物馆', '历史']
  };

  const stubMapOpt = new StubMapProvider(undefined, [poiChengduBowuguan]);

  const result = await runAdjustTripWorkflow(
    {
      tripId,
      instruction: '第二天太累了，想放慢节奏去室内展馆',
      expectedCurrentVersion: 1,
      targetDayIndex: 2,
      userId
    },
    { db: mockDb, llmProvider: stubLlmOpt, mapProvider: stubMapOpt }
  );

  // Version bumped to 2
  assert.equal(result.version, 2);
  assert.equal(result.appliedAction, 'optimize_day');
  assert.ok(result.summary.includes('优化'));

  // Day 2 updated to Chengdu Museum
  assert.equal(result.planSnapshot.days[1].items[0].name, '成都博物馆');

  // Day 1 & Day 3 hashes MUST be 100% identical
  const day1HashAfter = crypto
    .createHash('sha256')
    .update(JSON.stringify(result.planSnapshot.days[0]))
    .digest('hex');
  const day3HashAfter = crypto
    .createHash('sha256')
    .update(JSON.stringify(result.planSnapshot.days[2]))
    .digest('hex');

  assert.equal(day1HashAfter, day1HashBefore, 'Day 1 hash must be 100% identical');
  assert.equal(day3HashAfter, day3HashBefore, 'Day 3 hash must be 100% identical');
});

test('TASK-054: Acceptance Criterion 3 (Item replacement dispatch): Dispatches replace_item intent accurately', async () => {
  const { mockDb, store } = createMockDb();
  const tripId = 'trip-adjust-replace';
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

  let callCount = 0;
  const stubLlmReplace = new StubLLMProvider(() => {
    callCount++;
    if (callCount === 1) {
      return {
        action: 'replace_item',
        targetDayIndex: 1,
        targetItemNameOrId: '成都武侯祠博物馆',
        modifiedRequirements: '换成杜甫草堂'
      };
    }
    return MOCK_REPLACED_ITEM;
  });

  const stubMap = new StubMapProvider(undefined, [MOCK_REPLACEMENT_POI]);

  const result = await runAdjustTripWorkflow(
    {
      tripId,
      instruction: '把第一天的武侯祠换成杜甫草堂',
      expectedCurrentVersion: 1,
      targetDayIndex: 1,
      userId
    },
    { db: mockDb, llmProvider: stubLlmReplace, mapProvider: stubMap }
  );

  assert.equal(result.version, 2);
  assert.equal(result.appliedAction, 'replace_item');
  assert.equal(result.planSnapshot.days[0].items[0].name, '杜甫草堂博物馆');
  assert.ok(result.summary.includes('杜甫草堂博物馆'));
});

test('TASK-054: Acceptance Criterion 4: CAS concurrency conflict & permissions check', async () => {
  const { mockDb, store } = createMockDb();
  const tripId = 'trip-guards-adjust';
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

  const stubLlm = new StubLLMProvider(() => ({
    action: 'optimize_day',
    targetDayIndex: 1,
    modifiedRequirements: '放慢节奏'
  }));
  const stubMap = new StubMapProvider();

  // 1. Stranger access denied -> 403 TRIP_FORBIDDEN
  await assert.rejects(
    () =>
      runAdjustTripWorkflow(
        { tripId, instruction: '调整节奏', expectedCurrentVersion: 1, userId: strangerId },
        { db: mockDb, llmProvider: stubLlm, mapProvider: stubMap }
      ),
    (err: any) => err.code === 'TRIP_FORBIDDEN' && err.statusCode === 403
  );

  // 2. Stale version concurrency conflict -> 409 VERSION_CONFLICT
  store.trips.get(tripId).currentVersion = 3;
  await assert.rejects(
    () =>
      runAdjustTripWorkflow(
        { tripId, instruction: '调整节奏', expectedCurrentVersion: 1, userId: ownerId },
        { db: mockDb, llmProvider: stubLlm, mapProvider: stubMap }
      ),
    (err: any) => err.code === 'VERSION_CONFLICT' && err.statusCode === 409
  );
});

test('TASK-054: HTTP API POST /trips/:id/adjust endpoint integration', async () => {
  const { database, store } = createMockDb();
  const tripId = 'trip-api-adjust';
  const userId = 'user-api-adjust';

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

  let callCount = 0;
  const stubLlm = new StubLLMProvider(() => {
    callCount++;
    if (callCount === 1) {
      return {
        action: 'optimize_day',
        targetDayIndex: 2,
        modifiedRequirements: '放慢节奏，减少步行'
      };
    }
    return MOCK_REGENERATED_DAY2;
  });

  const poiChengduBowuguan: Poi = {
    provider: 'amap',
    providerPoiId: 'poi-chengdubowuguan',
    name: '成都博物馆',
    category: 'museum',
    location: { latitude: 30.658, longitude: 104.065 },
    address: '青羊区小河街1号',
    cityAdcode: '510100',
    cityName: '成都市',
    description: '综合性博物馆',
    businessHours: '09:00-17:00',
    rating: 4.8,
    images: [],
    tags: ['博物馆', '历史']
  };

  const stubMap = new StubMapProvider(undefined, [poiChengduBowuguan]);

  const app = buildApp(
    { logger: false },
    {
      database,
      llmProvider: stubLlm,
      mapProvider: stubMap,
      config: { jwtSecret: JWT_SECRET }
    }
  );

  const { token: userToken } = signJwt({ sub: userId, openid: 'wx-adjust' }, JWT_SECRET, 3600);
  const { token: strangerToken } = signJwt({ sub: 'user-stranger-99', openid: 'wx-999' }, JWT_SECRET, 3600);

  // 1. Unauthenticated -> 401
  const unauthRes = await app.inject({
    method: 'POST',
    url: `/api/v1/trips/${tripId}/adjust`,
    payload: { instruction: '第二天太累了想轻松点' }
  });
  assert.equal(unauthRes.statusCode, 401);

  // 2. Stranger -> 403
  const strangerRes = await app.inject({
    method: 'POST',
    url: `/api/v1/trips/${tripId}/adjust`,
    headers: { authorization: `Bearer ${strangerToken}` },
    payload: { instruction: '第二天太累了想轻松点' }
  });
  assert.equal(strangerRes.statusCode, 403);

  // 3. Authorized Owner -> 200 { data: { tripId, version: 2, planSnapshot, appliedAction, summary } }
  const okRes = await app.inject({
    method: 'POST',
    url: `/api/v1/trips/${tripId}/adjust`,
    headers: { authorization: `Bearer ${userToken}` },
    payload: { instruction: '第二天太累了想轻松点', expectedCurrentVersion: 1, targetDayIndex: 2 }
  });
  assert.equal(okRes.statusCode, 200);
  const okBody = JSON.parse(okRes.body);
  assert.equal(okBody.data.version, 2);
  assert.equal(okBody.data.tripId, tripId);
  assert.equal(okBody.data.appliedAction, 'optimize_day');
  assert.ok(okBody.data.summary);
  assert.equal(okBody.data.planSnapshot.days[1].items[0].name, '成都博物馆');
});
