import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app.js';
import { signJwt } from '../src/modules/auth/jwt.js';
import { AppError } from '../src/errors.js';
import { TripVersionService } from '../src/modules/trips/trip-version.service.js';
import {
  createTripVersionCasTransaction,
  findTripVersionByTripIdAndVersion,
  listTripVersionsByTripId
} from '../src/modules/trips/trip-version.repository.js';
import { trips, tripVersions, tripDays, tripItems } from '../src/db/schema/trips.js';
import type { TripPlan } from '@travel-miniapp/schemas';
import { createDatabase, type Database } from '../src/db/client.js';
import { users } from '../src/db/schema/users.js';

const JWT_SECRET = 'trip_version_test_jwt_secret_32_bytes_long!!';

const MOCK_PLAN_V1: TripPlan = {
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
    }
  ],
  accommodation: [
    {
      areaName: '春熙路/太古里商圈',
      recommendedReason: '核心商圈，交通与餐饮极便利',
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
    }
  ],
  budget: {
    totalEstimatedCny: 1500,
    currency: 'CNY',
    perPersonEstimatedCny: 750,
    categories: [{ category: '景点门票', estimatedCostCny: 200 }]
  },
  transportation: [{ type: 'transit', title: '市内地铁出行', description: '建议使用天府通乘车码' }],
  tips: ['成都市内打车与地铁均十分便捷'],
  dataNotices: []
};

const MOCK_PLAN_V2_REGEN_DAY1: TripPlan = {
  ...MOCK_PLAN_V1,
  days: [
    {
      dayIndex: 1,
      date: '2026-09-10',
      weatherDate: '2026-09-10',
      summary: '第一天（更新）：杜甫草堂与浣花溪漫步',
      items: [
        {
          clientId: 'item-201',
          type: 'attraction',
          name: '杜甫草堂博物馆',
          startTime: '09:00',
          endTime: '12:00',
          description: '诗歌圣地与园林风光',
          recommendationReason: '环境清幽，文化底蕴深厚',
          costBasis: 'provider',
          businessHoursStatus: 'verified',
          tips: ['雨后游览别有风味']
        }
      ]
    }
  ]
};

function extractValuesFromCondition(condition: any): any[] {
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
      for (const item of node) traverse(item);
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
    transaction: async (cb: (tx: any) => Promise<any>) => {
      return cb(mockDb);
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

        return {
          returning: doInsert
        };
      }
    }),
    select: (cols?: any) => ({
      from: (table?: any) => ({
        where: (condition: any) => {
          const vals = extractValuesFromCondition(condition);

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
            orderBy: (orderCol?: any) => results.sort((a, b) => (a.version ?? 0) - (b.version ?? 0)),
            then: (resolve: any, reject?: any) => Promise.resolve(results).then(resolve, reject)
          };
        }
      })
    }),
    update: (table: any) => ({
      set: (val: any) => ({
        where: (condition: any) => ({
          returning: async () => {
            const vals = extractValuesFromCondition(condition);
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
// TASK-051 Unit & Integration Tests
// ============================================================================

test('TASK-051: Immutability of old versions: creating Version 2 leaves Version 1 untouched', async () => {
  const { mockDb, store } = createMockDb();
  const tripId = 'trip-immutable-test';
  const userId = 'user-001';

  // Seed Trip at Version 1
  store.trips.set(tripId, {
    id: tripId,
    userId,
    destinationName: '成都市',
    status: 'ready',
    currentVersion: 1,
    deletedAt: null
  });

  // Seed Version 1
  store.tripVersions.set(`ver-${tripId}-1`, {
    id: `ver-${tripId}-1`,
    tripId,
    version: 1,
    sourceVersion: null,
    changeType: 'initial',
    planSnapshot: MOCK_PLAN_V1,
    promptVersion: '2026-08-31.v1',
    createdAt: new Date('2026-09-01T08:00:00Z')
  });

  const createdV2 = await createTripVersionCasTransaction(mockDb, {
    tripId,
    expectedCurrentVersion: 1,
    plan: MOCK_PLAN_V2_REGEN_DAY1,
    changeType: 'regenerate_day',
    createdBy: userId
  });

  assert.equal(createdV2.version, 2, 'New version number must be incremented to 2');
  assert.equal(createdV2.sourceVersion, 1, 'sourceVersion must record base version 1');
  assert.equal(createdV2.changeType, 'regenerate_day');

  // Verify trip currentVersion is updated to 2
  const currentTrip = store.trips.get(tripId);
  assert.equal(currentTrip.currentVersion, 2, 'Trip currentVersion must be updated to 2');

  // Verify Version 1 is still intact and immutable
  const v1Record = store.tripVersions.get(`ver-${tripId}-1`);
  assert.equal(v1Record.version, 1);
  assert.equal(v1Record.planSnapshot.days[0].summary, '第一天：成都市区三国文化与宽窄巷子体验');
  assert.equal(v1Record.planSnapshot.days[0].items[0].name, '成都武侯祠博物馆');

  // Verify Version 2 has updated day 1 plan
  const v2Plan = createdV2.planSnapshot as TripPlan;
  assert.equal(v2Plan.days[0].summary, '第一天（更新）：杜甫草堂与浣花溪漫步');
  assert.equal(v2Plan.days[0].items[0].name, '杜甫草堂博物馆');
});

test('TASK-051: Compare-And-Set concurrency conflict: two simultaneous edits with same base version', async () => {
  const { mockDb, store } = createMockDb();
  const tripId = 'trip-cas-concurrency';
  const userId = 'user-001';

  store.trips.set(tripId, {
    id: tripId,
    userId,
    destinationName: '成都市',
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
    planSnapshot: MOCK_PLAN_V1,
    promptVersion: '2026-08-31.v1',
    createdAt: new Date()
  });

  // Session A successfully commits version 2 based on version 1
  const v2Result = await createTripVersionCasTransaction(mockDb, {
    tripId,
    expectedCurrentVersion: 1,
    plan: MOCK_PLAN_V2_REGEN_DAY1,
    changeType: 'regenerate_day',
    createdBy: userId
  });
  assert.equal(v2Result.version, 2);

  // Session B attempts to commit version 2 based on old version 1 -> Must throw VERSION_CONFLICT 409
  await assert.rejects(
    () =>
      createTripVersionCasTransaction(mockDb, {
        tripId,
        expectedCurrentVersion: 1, // Stale version! (Trip is now at version 2)
        plan: MOCK_PLAN_V1,
        changeType: 'adjust',
        createdBy: userId
      }),
    (err: any) => {
      assert.equal(err instanceof AppError, true);
      assert.equal(err.code, 'VERSION_CONFLICT');
      assert.equal(err.statusCode, 409);
      assert.ok(err.message.includes('Version conflict'));
      return true;
    }
  );
});

test('TASK-051: TripVersionService permissions and query isolation', async () => {
  const { mockDb, store } = createMockDb();
  const tripId = 'trip-service-perms';
  const ownerUserId = 'user-owner';
  const strangerUserId = 'user-stranger';

  store.trips.set(tripId, {
    id: tripId,
    userId: ownerUserId,
    destinationName: '成都市',
    status: 'ready',
    currentVersion: 2,
    deletedAt: null
  });

  const v1 = {
    id: 'ver-1',
    tripId,
    version: 1,
    sourceVersion: null,
    changeType: 'initial',
    planSnapshot: MOCK_PLAN_V1,
    promptVersion: '2026-08-31.v1',
    createdAt: new Date('2026-09-01T08:00:00Z')
  };

  const v2 = {
    id: 'ver-2',
    tripId,
    version: 2,
    sourceVersion: 1,
    changeType: 'regenerate_day',
    planSnapshot: MOCK_PLAN_V2_REGEN_DAY1,
    promptVersion: '2026-08-31.v1',
    createdAt: new Date('2026-09-01T09:00:00Z')
  };

  store.tripVersions.set('ver-1', v1);
  store.tripVersions.set('ver-2', v2);

  const service = new TripVersionService(mockDb);

  // 1. Owner lists versions -> returns both versions
  const versionList = await service.listVersions(ownerUserId, tripId);
  assert.equal(versionList.length, 2);
  assert.equal(versionList[0].version, 1);
  assert.equal(versionList[1].version, 2);
  assert.equal(versionList[1].sourceVersion, 1);

  // 2. Stranger tries to list versions -> 403 TRIP_FORBIDDEN
  await assert.rejects(
    () => service.listVersions(strangerUserId, tripId),
    (err: any) => err.code === 'TRIP_FORBIDDEN' && err.statusCode === 403
  );

  // 3. Stranger tries to get Version 1 -> 403 TRIP_FORBIDDEN
  await assert.rejects(
    () => service.getVersion(strangerUserId, tripId, 1),
    (err: any) => err.code === 'TRIP_FORBIDDEN' && err.statusCode === 403
  );

  // 4. Owner queries non-existent Version 99 -> 404 VERSION_NOT_FOUND
  await assert.rejects(
    () => service.getVersion(ownerUserId, tripId, 99),
    (err: any) => err.code === 'VERSION_NOT_FOUND' && err.statusCode === 404
  );
});

test('TASK-051: HTTP API GET /trips/:id/versions and GET /trips/:id/versions/:version', async () => {
  const { database, store } = createMockDb();
  const tripId = 'trip-api-test-100';
  const userId = 'user-api-100';

  store.trips.set(tripId, {
    id: tripId,
    userId,
    destinationName: '成都市',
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
    planSnapshot: MOCK_PLAN_V1,
    promptVersion: '2026-08-31.v1',
    createdAt: new Date('2026-09-01T08:00:00Z')
  });

  const app = buildApp(
    { logger: false },
    {
      database,
      config: { jwtSecret: JWT_SECRET }
    }
  );

  const { token: userToken } = signJwt({ sub: userId, openid: 'wx-100' }, JWT_SECRET, 3600);
  const { token: strangerToken } = signJwt({ sub: 'user-stranger', openid: 'wx-999' }, JWT_SECRET, 3600);

  // 1. Unauthenticated -> 401
  const unauthRes = await app.inject({
    method: 'GET',
    url: `/api/v1/trips/${tripId}/versions`
  });
  assert.equal(unauthRes.statusCode, 401);

  // 2. Unauthorized user -> 403
  const strangerRes = await app.inject({
    method: 'GET',
    url: `/api/v1/trips/${tripId}/versions`,
    headers: { authorization: `Bearer ${strangerToken}` }
  });
  assert.equal(strangerRes.statusCode, 403);
  assert.equal(JSON.parse(strangerRes.body).error.code, 'TRIP_FORBIDDEN');

  // 3. Authorized Owner -> 200 list versions
  const listRes = await app.inject({
    method: 'GET',
    url: `/api/v1/trips/${tripId}/versions`,
    headers: { authorization: `Bearer ${userToken}` }
  });
  assert.equal(listRes.statusCode, 200);
  const listBody = JSON.parse(listRes.body);
  assert.ok(Array.isArray(listBody.data.items));
  assert.equal(listBody.data.items.length, 1);
  assert.equal(listBody.data.items[0].version, 1);

  // 4. Authorized Owner -> 200 get version detail
  const detailRes = await app.inject({
    method: 'GET',
    url: `/api/v1/trips/${tripId}/versions/1`,
    headers: { authorization: `Bearer ${userToken}` }
  });
  assert.equal(detailRes.statusCode, 200);
  const detailBody = JSON.parse(detailRes.body);
  assert.equal(detailBody.data.version, 1);
  assert.equal(detailBody.data.planSnapshot.destination.name, '成都市');
});

const liveDbUrl = process.env.DATABASE_URL || process.env.TEST_DATABASE_URL;

test('TASK-051: real PostgreSQL concurrent CAS returns VERSION_CONFLICT', { skip: !liveDbUrl }, async (t) => {
  if (!liveDbUrl) return;

  const { db, close } = createDatabase(liveDbUrl);
  const userId = randomUUID();
  const tripId = randomUUID();

  t.after(async () => {
    await db.delete(users).where(eq(users.id, userId));
    await close();
  });

  await db.insert(users).values({ id: userId, openid: `cas_${randomUUID()}` });
  await db.insert(trips).values({
    id: tripId,
    userId,
    destinationName: '成都市',
    destinationAdcode: '510100',
    destinationCityCode: '028',
    destinationLatitude: 30.5728,
    destinationLongitude: 104.0668,
    startDate: '2026-09-10',
    endDate: '2026-09-12',
    peopleCount: 2,
    preferences: ['culture'],
    pace: 'normal',
    transportPreference: 'public_transit',
    status: 'ready',
    currentVersion: 1
  });
  await db.insert(tripVersions).values({
    tripId,
    version: 1,
    sourceVersion: null,
    changeType: 'initial',
    requestSnapshot: {},
    planSnapshot: MOCK_PLAN_V1,
    promptVersion: '2026-09-01.v1',
    createdBy: userId
  });

  const results = await Promise.allSettled([
    createTripVersionCasTransaction(db, {
      tripId,
      expectedCurrentVersion: 1,
      plan: MOCK_PLAN_V2_REGEN_DAY1,
      changeType: 'regenerate_day',
      createdBy: userId
    }),
    createTripVersionCasTransaction(db, {
      tripId,
      expectedCurrentVersion: 1,
      plan: MOCK_PLAN_V1,
      changeType: 'adjust',
      createdBy: userId
    })
  ]);

  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  const rejected = results.find((result) => result.status === 'rejected');
  assert.ok(rejected && rejected.status === 'rejected');
  assert.equal(rejected.reason instanceof AppError, true);
  assert.equal(rejected.reason.code, 'VERSION_CONFLICT');
  assert.equal(rejected.reason.statusCode, 409);
});
