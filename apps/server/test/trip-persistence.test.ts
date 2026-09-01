import assert from 'node:assert/strict';
import test from 'node:test';
import { TripDetailSchema, Value, type TripPlan } from '@travel-miniapp/schemas';
import { buildApp } from '../src/app.js';
import { signJwt } from '../src/modules/auth/jwt.js';
import type { Database } from '../src/db/client.js';
import { tripDays, tripItems, tripVersions, type Trip } from '../src/db/schema/trips.js';
import {
  findTripVersionByTripIdAndVersion,
  saveTripVersionTransaction
} from '../src/modules/trips/trip-version.repository.js';
import { mapTripDetail } from '../src/modules/trips/trip-detail.mapper.js';
import { TripService } from '../src/modules/trips/trip.service.js';
import { AppError } from '../src/errors.js';

const JWT_SECRET = 'test_jwt_secret_32_characters_long!!';

const samplePlan: TripPlan = {
  schemaVersion: 1,
  destination: {
    name: '成都市',
    adcode: '510100',
    cityCode: '028',
    location: { latitude: 30.5728, longitude: 104.0668 }
  },
  startDate: '2026-09-01',
  endDate: '2026-09-02',
  peopleCount: 2,
  preferences: ['culture', 'nature'],
  pace: 'normal',
  weather: [
    {
      date: '2026-09-01',
      weatherType: 'forecast',
      condition: '多云',
      tempMinC: 20,
      tempMaxC: 28,
      precipitationMm: 0,
      windScale: '2级',
      airQuality: '优',
      sourceName: 'qweather',
      sourceUpdatedAt: '2026-08-31T00:00:00Z',
      confidenceNote: null
    },
    {
      date: '2026-09-02',
      weatherType: 'forecast',
      condition: '晴',
      tempMinC: 21,
      tempMaxC: 29,
      precipitationMm: 0,
      windScale: '1级',
      airQuality: '优',
      sourceName: 'qweather',
      sourceUpdatedAt: '2026-08-31T00:00:00Z',
      confidenceNote: null
    }
  ],
  accommodation: [
    {
      areaName: '春熙路/太古里商圈',
      recommendedReason: '交通便利，餐饮丰富',
      budgetTier: 'comfort',
      location: { latitude: 30.6567, longitude: 104.0817 }
    }
  ],
  days: [
    {
      dayIndex: 1,
      date: '2026-09-01',
      weatherDate: '2026-09-01',
      summary: '古蜀文化与历史街区',
      items: [
        {
          clientId: 'item_1_1',
          type: 'attraction',
          poiId: 'a0000000-0000-0000-0000-000000000001',
          name: '锦里古街',
          startTime: '09:30',
          endTime: '12:00',
          description: '漫步三国文化街区，体验老成都民俗风情。',
          recommendationReason: '经典历史街区',
          costBasis: 'provider',
          businessHoursStatus: 'verified',
          tips: ['建议早点前往避免拥挤']
        }
      ]
    },
    {
      dayIndex: 2,
      date: '2026-09-02',
      weatherDate: '2026-09-02',
      summary: '萌兰与大熊猫自然体验',
      items: [
        {
          clientId: 'item_2_1',
          type: 'attraction',
          poiId: 'a0000000-0000-0000-0000-000000000002',
          name: '成都大熊猫繁育研究基地',
          startTime: '08:30',
          endTime: '12:00',
          description: '早晨前往熊猫基地，观赏可爱大熊猫进食与活动。',
          recommendationReason: '成都必游景点',
          costBasis: 'provider',
          businessHoursStatus: 'verified',
          tips: ['熊猫早晨最活跃']
        }
      ]
    }
  ],
  budget: {
    totalEstimatedCny: 1500,
    currency: 'CNY',
    perPersonEstimatedCny: 750,
    categories: [
      {
        category: 'attraction',
        estimatedCostCny: 200,
        description: '门票费用'
      }
    ]
  },
  transportation: [
    {
      type: 'metro',
      title: '成都市内地铁出行',
      description: '成都地铁网络覆盖主要景区，推荐使用天府通乘车。'
    }
  ],
  tips: ['注意防晒与随身携带雨具'],
  dataNotices: []
};

function createMockPersistenceDb() {
  const tripStore = new Map<string, any>();
  const versionStore = new Map<string, any>();
  const dayStore = new Map<string, any>();
  const itemStore = new Map<string, any>();

  let versionIdCounter = 1;
  let dayIdCounter = 1;
  let itemIdCounter = 1;

  let shouldFailItemInsert = false;

  const mockDb: any = {
    transaction: async (cb: (tx: any) => Promise<any>) => {
      // Snapshot state for atomic rollback simulation
      const versionSnapshot = new Map(versionStore);
      const daySnapshot = new Map(dayStore);
      const itemSnapshot = new Map(itemStore);
      const tripSnapshot = new Map(
        Array.from(tripStore.entries()).map(([k, v]) => [k, { ...v }])
      );

      try {
        return await cb(mockDb);
      } catch (err) {
        // Rollback
        versionStore.clear();
        versionSnapshot.forEach((v, k) => versionStore.set(k, v));
        dayStore.clear();
        daySnapshot.forEach((v, k) => dayStore.set(k, v));
        itemStore.clear();
        itemSnapshot.forEach((v, k) => itemStore.set(k, v));
        tripStore.clear();
        tripSnapshot.forEach((v, k) => tripStore.set(k, v));
        throw err;
      }
    },
    select: () => ({
      from: (table: any) => ({
        where: (condition: any) => {
          return {
            limit: async () => {
              // Extract string values
              const values: any[] = [];
              const traverse = (node: any) => {
                if (!node || typeof node !== 'object') return;
                if ('value' in node) values.push(node.value);
                if (Array.isArray(node)) node.forEach(traverse);
                if (node.queryChunks) node.queryChunks.forEach(traverse);
                if (node.conditions) node.conditions.forEach(traverse);
                if (node.left) traverse(node.left);
                if (node.right) traverse(node.right);
              };
              traverse(condition);

              if (table.planSnapshot !== undefined) {
                for (const v of versionStore.values()) {
                  if (values.includes(v.tripId) && values.includes(v.version)) {
                    return [v];
                  }
                }
                return [];
              }

              if (table.destinationName !== undefined) {
                for (const t of tripStore.values()) {
                  if (values.includes(t.id)) {
                    if (values.some((val) => typeof val === 'string' && (val.startsWith('user-') || val.startsWith('u-')))) {
                      if (values.includes(t.userId)) return [t];
                      return [];
                    }
                    return [t];
                  }
                }
                return [];
              }

              return [];
            }
          };
        }
      })
    }),
    insert: (table: any) => ({
      values: (val: any) => {
        const executeInsert = async () => {
          if (table === tripVersions || (val && val.planSnapshot !== undefined)) {
            const id = `version-${versionIdCounter++}`;
            const record = { id, ...val, createdAt: new Date() };
            versionStore.set(id, record);
            return [record];
          }
          if (table === tripDays || (val && val.dayIndex !== undefined)) {
            const id = `day-${dayIdCounter++}`;
            const record = { id, ...val };
            dayStore.set(id, record);
            return [record];
          }
          if (table === tripItems || (val && val.sortOrder !== undefined)) {
            if (shouldFailItemInsert) {
              throw new AppError('DATABASE_ERROR', 500, 'Simulated trip item insert failure');
            }
            const id = `item-${itemIdCounter++}`;
            const record = { id, ...val };
            itemStore.set(id, record);
            return [record];
          }
          return [{ id: 'mock-id', ...val }];
        };

        return {
          returning: executeInsert,
          then: (resolve: any, reject: any) => executeInsert().then(resolve, reject)
        };
      }
    }),
    update: (table: any) => ({
      set: (val: any) => ({
        where: (condition: any) => {
          const executeUpdate = async () => {
            const values: any[] = [];
            const traverse = (node: any) => {
              if (!node || typeof node !== 'object') return;
              if ('value' in node) values.push(node.value);
              if (Array.isArray(node)) node.forEach(traverse);
              if (node.queryChunks) node.queryChunks.forEach(traverse);
              if (node.conditions) node.conditions.forEach(traverse);
            };
            traverse(condition);

            for (const [id, t] of tripStore.entries()) {
              if (values.includes(id)) {
                const updated = { ...t, ...val, updatedAt: new Date() };
                tripStore.set(id, updated);
                return [updated];
              }
            }
            return [{ id: 'updated', ...val }];
          };

          return {
            returning: executeUpdate,
            then: (resolve: any, reject: any) => executeUpdate().then(resolve, reject)
          };
        }
      })
    })
  };

  return {
    mockDb,
    tripStore,
    versionStore,
    dayStore,
    itemStore,
    setShouldFailItemInsert: (fail: boolean) => {
      shouldFailItemInsert = fail;
    }
  };
}

test('saveTripVersionTransaction: atomically writes version, days, items, and updates trip', async () => {
  const env = createMockPersistenceDb();

  const tripId = 'trip-atom-01';
  env.tripStore.set(tripId, {
    id: tripId,
    userId: 'user-01',
    status: 'generating',
    currentVersion: 0,
    destinationName: '成都市',
    destinationAdcode: '510100',
    destinationCityCode: '028',
    destinationLatitude: 30.5728,
    destinationLongitude: 104.0668,
    startDate: '2026-09-01',
    endDate: '2026-09-02',
    peopleCount: 2,
    preferences: ['culture', 'nature'],
    pace: 'normal',
    transportPreference: 'public_transit',
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null
  });

  // 1. Execute transactional save
  const version = await saveTripVersionTransaction(env.mockDb, {
    tripId,
    plan: samplePlan,
    version: 1,
    promptVersion: '2026-08-31.v1',
    createdBy: 'user-01'
  });

  assert.ok(version.id);
  assert.equal(version.version, 1);
  assert.equal(version.tripId, tripId);

  // 2. Verify version, days, and items written
  assert.equal(env.versionStore.size, 1);
  assert.equal(env.dayStore.size, 2);
  assert.equal(env.itemStore.size, 2);

  // 3. Verify trip status and currentVersion updated
  const updatedTrip = env.tripStore.get(tripId);
  assert.equal(updatedTrip.currentVersion, 1);
  assert.equal(updatedTrip.status, 'ready');
});

test('saveTripVersionTransaction: rolls back completely on item insert failure', async () => {
  const env = createMockPersistenceDb();

  const tripId = 'trip-rollback-01';
  env.tripStore.set(tripId, {
    id: tripId,
    userId: 'user-01',
    status: 'generating',
    currentVersion: 0,
    createdAt: new Date(),
    updatedAt: new Date()
  });

  env.setShouldFailItemInsert(true);

  // Attempt save and assert failure
  await assert.rejects(
    async () => {
      await saveTripVersionTransaction(env.mockDb, {
        tripId,
        plan: samplePlan,
        version: 1
      });
    },
    (err: unknown) => {
      assert.ok(err instanceof AppError);
      assert.equal(err.code, 'DATABASE_ERROR');
      return true;
    }
  );

  // Assert complete rollback: 0 versions, 0 days, 0 items, trip currentVersion unchanged
  assert.equal(env.versionStore.size, 0);
  assert.equal(env.dayStore.size, 0);
  assert.equal(env.itemStore.size, 0);

  const untouchedTrip = env.tripStore.get(tripId);
  assert.equal(untouchedTrip.currentVersion, 0);
  assert.equal(untouchedTrip.status, 'generating');
});

test('saveTripVersionTransaction: is idempotent and prevents duplicate versions on repeated consumption', async () => {
  const env = createMockPersistenceDb();

  const tripId = 'trip-idempotent-01';
  env.tripStore.set(tripId, {
    id: tripId,
    userId: 'user-01',
    status: 'generating',
    currentVersion: 0
  });

  // 1. First save
  const v1 = await saveTripVersionTransaction(env.mockDb, {
    tripId,
    plan: samplePlan,
    version: 1
  });

  assert.equal(env.versionStore.size, 1);
  assert.equal(env.dayStore.size, 2);

  // 2. Second save with identical version
  const v2 = await saveTripVersionTransaction(env.mockDb, {
    tripId,
    plan: samplePlan,
    version: 1
  });

  // Idempotent: Still only 1 version, 2 days, 2 items, returns same version record
  assert.equal(env.versionStore.size, 1);
  assert.equal(env.dayStore.size, 2);
  assert.equal(env.itemStore.size, 2);
  assert.equal(v2.id, v1.id);
});

test('TripService.getTripDetail: returns complete planSnapshot conforming to TripDetailSchema', async () => {
  const env = createMockPersistenceDb();

  const tripId = 'trip-detail-01';
  const trip: Trip = {
    id: tripId,
    userId: 'user-01',
    destinationName: '成都市',
    destinationAdcode: '510100',
    destinationCityCode: '028',
    destinationLatitude: 30.5728,
    destinationLongitude: 104.0668,
    startDate: '2026-09-01' as any,
    endDate: '2026-09-02' as any,
    peopleCount: 2,
    departureCity: '北京',
    budgetTotal: '3000.00' as any,
    preferences: ['culture', 'nature'] as any,
    pace: 'normal' as any,
    transportPreference: 'public_transit' as any,
    additionalRequirements: '想看大熊猫',
    status: 'ready' as any,
    currentVersion: 1,
    shareToken: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null
  };
  env.tripStore.set(tripId, trip);

  // Save version
  await saveTripVersionTransaction(env.mockDb, {
    tripId,
    plan: samplePlan,
    version: 1
  });

  const tripService = new TripService(env.mockDb);
  const detail = await tripService.getTripDetail('user-01', tripId);

  // 1. Validate against TypeBox TripDetailSchema
  assert.equal(Value.Check(TripDetailSchema, detail), true);

  // 2. Validate detail fields
  assert.equal(detail.id, tripId);
  assert.equal(detail.currentVersion, 1);
  assert.equal(detail.status, 'ready');
  assert.ok(detail.planSnapshot);
  assert.equal(detail.planSnapshot.destination.name, '成都市');
  assert.equal(detail.planSnapshot.days.length, 2);
  assert.equal(detail.planSnapshot.days[0].items.length, 1);
  assert.equal(detail.planSnapshot.days[0].items[0].name, '锦里古街');
});
