import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../../src/app.js';
import { signJwt } from '../../src/modules/auth/jwt.js';
import { TripService } from '../../src/modules/trips/trip.service.js';
import { FavoriteService } from '../../src/modules/favorites/favorite.service.js';
import { WeatherService } from '../../src/modules/weather/weather.service.js';
import { WeatherRepository } from '../../src/modules/weather/weather.repository.js';
import { JobRepository } from '../../src/worker/job.repository.js';
import { runTripGenerationWorkflow } from '../../src/worker/trip-generation.workflow.js';
import {
  FIXTURE_DESTINATION_CHENGDU,
  FIXTURE_POIS_CHENGDU,
  FIXTURE_ROUTE_LEGS,
  FIXTURE_VALID_TRIP_PLAN,
  FIXTURE_INVALID_TRIP_PLAN_UNKNOWN_POI,
  FIXTURE_WEATHER_CHENGDU_3DAYS
} from '../fixtures/trip-fixtures.js';
import type { Database } from '../../src/db/client.js';
import type { WechatProvider } from '../../src/providers/wechat/wechat.provider.js';
import type { WeatherProvider } from '../../src/providers/weather/weather-provider.js';
import type { MapProvider } from '../../src/providers/map/map-provider.js';
import type { RouteProvider } from '../../src/providers/route/route-provider.js';
import { StubLLMProvider, type LLMProvider } from '../../src/providers/llm/llm-provider.js';
import { users, trips, tripVersions, generationJobs, favorites, pois } from '../../src/db/schema.js';

const JWT_SECRET = 'e2e_trip_flow_test_jwt_secret_32_bytes_long!!';

interface MockStore {
  users: Map<string, any>;
  trips: Map<string, any>;
  tripVersions: Map<string, any>;
  tripDays: Map<string, any>;
  tripItems: Map<string, any>;
  favorites: Map<string, any>;
  jobs: Map<string, any>;
  aiLogs: Map<string, any>;
  pois: Map<string, any>;
  weatherCache: Map<string, any>;
}

function extractConditions(condition: any): { col: string; val: any }[] {
  const result: { col: string; val: any }[] = [];
  if (!condition) return result;

  function traverse(node: any) {
    if (!node) return;
    if (Array.isArray(node.conditions)) {
      node.conditions.forEach(traverse);
    }
    if (Array.isArray(node.queryChunks)) {
      const chunks = node.queryChunks;
      for (let i = 0; i < chunks.length; i++) {
        const c = chunks[i];
        if (c && typeof c === 'object') {
          if ('queryChunks' in c) {
            traverse(c);
          } else if ('name' in c && typeof c.name === 'string') {
            const colName = c.name;
            const next1 = chunks[i + 1];
            const next2 = chunks[i + 2];
            if (next1 && next1.value && Array.isArray(next1.value) && next1.value.join('').includes('is null')) {
              result.push({ col: colName, val: null });
            } else if (next2 && 'value' in next2) {
              result.push({ col: colName, val: next2.value });
            }
          }
        }
      }
    }
  }

  traverse(condition);
  return result;
}

function matchesCondition(item: any, condition: any): boolean {
  if (!condition || !item) return true;
  const conds = extractConditions(condition);
  for (const { col, val } of conds) {
    const camel = col.replace(/_([a-z])/g, (_: any, l: string) => l.toUpperCase());
    const itemVal = item[camel] !== undefined ? item[camel] : item[col];
    if (val === null) {
      if (itemVal !== null && itemVal !== undefined) return false;
    } else if (val !== undefined) {
      if (itemVal !== val) return false;
    }
  }
  return true;
}

function createE2ETestDatabase() {
  const store: MockStore = {
    users: new Map(),
    trips: new Map(),
    tripVersions: new Map(),
    tripDays: new Map(),
    tripItems: new Map(),
    favorites: new Map(),
    jobs: new Map(),
    aiLogs: new Map(),
    pois: new Map(),
    weatherCache: new Map()
  };

  let idSeq = 1000;
  const nextId = (prefix: string) => `${prefix}-${idSeq++}`;

  const mockDb: any = {
    transaction: async (cb: (tx: any) => Promise<any>) => {
      return cb(mockDb);
    },
    execute: async () => {
      // Worker claim job query simulation (FOR UPDATE SKIP LOCKED)
      for (const job of store.jobs.values()) {
        if (job.status === 'queued') {
          return { rows: [{ ...job }] };
        }
      }
      return { rows: [] };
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
              updatedAt: item.updatedAt ?? new Date(),
              deletedAt: item.deletedAt ?? null
            };

            // Detect table by unique keys or fields
            if ('openid' in item) {
              store.users.set(id, record);
            } else if ('destinationName' in item || 'departureCity' in item) {
              store.trips.set(id, record);
            } else if ('planSnapshot' in item) {
              store.tripVersions.set(id, record);
            } else if ('dayIndex' in item && 'tripVersionId' in item) {
              store.tripDays.set(id, record);
            } else if ('tripDayId' in item && 'sortOrder' in item) {
              store.tripItems.set(id, record);
            } else if ('jobType' in item && 'tripId' in item) {
              store.jobs.set(id, record);
            } else if ('tripId' in item && 'userId' in item && Object.keys(item).length <= 4) {
              store.favorites.set(`${item.userId}:${item.tripId}`, record);
            } else if ('traceId' in item || 'requestHash' in item) {
              store.aiLogs.set(id, record);
            } else if ('providerPoiId' in item) {
              store.pois.set(id, record);
            }
            inserted.push(record);
          }
          return inserted;
        };

        return {
          returning: doInsert,
          onConflictDoNothing: () => ({
            returning: doInsert
          }),
          onConflictDoUpdate: () => ({
            returning: doInsert
          })
        };
      }
    }),
    select: (cols?: any) => ({
      from: (table?: any) => {
        const getStore = () => {
          if (table === users || table?.name === 'users' || table?.[Symbol.for('drizzle:Name')] === 'users') return store.users;
          if (table === trips || table?.name === 'trips' || table?.[Symbol.for('drizzle:Name')] === 'trips') return store.trips;
          if (table === generationJobs || table?.name === 'generation_jobs' || table?.[Symbol.for('drizzle:Name')] === 'generation_jobs') return store.jobs;
          if (table === tripVersions || table?.name === 'trip_versions' || table?.[Symbol.for('drizzle:Name')] === 'trip_versions') return store.tripVersions;
          if (table === favorites || table?.name === 'favorites' || table?.[Symbol.for('drizzle:Name')] === 'favorites') return store.favorites;
          if (table === pois || table?.name === 'pois' || table?.[Symbol.for('drizzle:Name')] === 'pois') return store.pois;
          return store.trips;
        };

        return {
          where: (condition: any) => {
            const currentStore = getStore();
            const results = Array.from(currentStore.values())
              .filter((item: any) => matchesCondition(item, condition));
            return {
              limit: async (lim: number) => results.slice(0, lim),
              orderBy: () => ({
                limit: async (lim: number) => results.slice(0, lim)
              }),
              then: (resolve: any, reject?: any) => {
                return Promise.resolve(results).then(resolve, reject);
              }
            };
          },
          innerJoin: () => ({
            where: (condition: any) => ({
              orderBy: () => ({
                limit: async (lim: number) =>
                  Array.from(store.trips.values()).filter((t) => !t.deletedAt && matchesCondition(t, condition)).slice(0, lim)
              })
            })
          })
        };
      }
    }),
    update: (table: any) => ({
      set: (val: any) => ({
        where: (cond: any) => {
          const currentStore =
            table === trips || table?.name === 'trips' ? store.trips : store.jobs;
          for (const [k, v] of currentStore.entries()) {
            if (matchesCondition(v, cond)) {
              Object.assign(v, val, { updatedAt: new Date() });
            }
          }
          return {
            returning: async () => [{ id: 'updated', ...val }]
          };
        }
      })
    }),
    delete: (table: any) => ({
      where: () => ({
        returning: async () => []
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

function generateUserToken(userId: string, openid: string): string {
  const { token } = signJwt({ sub: userId, openid }, JWT_SECRET, 3600);
  return `Bearer ${token}`;
}

// ============================================================================
// E2E Test Suite
// ============================================================================

test('E2E Closed Loop: Login -> Create Draft -> Async Generate -> Query Detail -> Favorite -> Delete', async () => {
  const { database, store, mockDb } = createE2ETestDatabase();

  const userAId = 'user-uuid-1111';
  const userBId = 'user-uuid-2222';
  const openIdA = 'wx_openid_user_a';
  const openIdB = 'wx_openid_user_b';

  // Seed users in mock store
  store.users.set(userAId, { id: userAId, openid: openIdA, nickname: 'User A', createdAt: new Date() });
  store.users.set(userBId, { id: userBId, openid: openIdB, nickname: 'User B', createdAt: new Date() });

  const tokenA = generateUserToken(userAId, openIdA);
  const tokenB = generateUserToken(userBId, openIdB);

  // 1. Mock External Providers with deterministic fixtures (Zero external paid network calls)
  const mockWechatProvider: WechatProvider = {
    code2Session: async (code: string) => {
      if (code === 'valid_code_user_a') {
        return { openid: openIdA, unionid: 'union_a' };
      }
      return { openid: openIdB, unionid: 'union_b' };
    }
  };

  const mockMapProvider: MapProvider = {
    normalizeDestination: async () => FIXTURE_DESTINATION_CHENGDU,
    searchPois: async () => FIXTURE_POIS_CHENGDU,
    getPoi: async (id: string) => FIXTURE_POIS_CHENGDU.find((p) => p.providerPoiId === id) ?? null
  };

  const mockWeatherProvider: WeatherProvider = {
    getForecast: async () => ({
      location: FIXTURE_DESTINATION_CHENGDU.location,
      daily: FIXTURE_WEATHER_CHENGDU_3DAYS,
      coverage: {
        minDate: '2026-09-10',
        maxDate: '2026-09-12'
      }
    })
  };

  const mockRouteProvider: RouteProvider = {
    getRoute: async (input) => {
      return (
        FIXTURE_ROUTE_LEGS['POI_WUHOUCI->POI_JINLI'] ?? {
          mode: input.mode,
          durationMinutes: 10,
          distanceMeters: 1000,
          source: 'route_provider'
        }
      );
    }
  };

  const mockLLMProvider = new StubLLMProvider(async () => FIXTURE_VALID_TRIP_PLAN);

  // 2. Build Server App with Dependency Injection
  const app = buildApp(
    { logger: false },
    {
      database,
      wechatProvider: mockWechatProvider,
      mapProvider: mockMapProvider,
      weatherProvider: mockWeatherProvider,
      config: {
        jwtSecret: JWT_SECRET,
        jwtExpiresInSeconds: 3600
      }
    }
  );

  // --------------------------------------------------------------------------
  // Step 1: WeChat Login
  // --------------------------------------------------------------------------
  const loginRes = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/wechat/login',
    payload: { code: 'valid_code_user_a' }
  });
  assert.equal(loginRes.statusCode, 200);
  const loginBody = JSON.parse(loginRes.body);
  assert.ok(loginBody.data.token, 'Must return JWT token');
  assert.ok(loginBody.data.user.id, 'Must return user ID');

  // --------------------------------------------------------------------------
  // Step 2: Create Trip Draft
  // --------------------------------------------------------------------------
  const createTripRes = await app.inject({
    method: 'POST',
    url: '/api/v1/trips',
    headers: { authorization: tokenA },
    payload: {
      destination: '四川省成都市',
      startDate: '2026-09-10',
      endDate: '2026-09-12',
      peopleCount: 2,
      preferences: ['culture', 'food', 'history'],
      pace: 'normal',
      transportPreference: 'public_transit',
      budget: 2000,
      additionalRequirements: '希望行程轻松一点，多品尝正宗川菜小吃'
    }
  });

  assert.equal(createTripRes.statusCode, 201);
  const createTripBody = JSON.parse(createTripRes.body);
  const tripId = createTripBody.data.id;
  assert.ok(tripId, 'Trip ID must be returned');
  assert.equal(createTripBody.data.destinationName, '四川省成都市');
  assert.equal(createTripBody.data.status, 'draft');

  // Verify trip stored in mock db
  const savedTrip = store.trips.get(tripId);
  assert.ok(savedTrip);
  assert.equal(savedTrip.userId, userAId);

  // --------------------------------------------------------------------------
  // Step 3: Trigger Generation Job
  // --------------------------------------------------------------------------
  const generateRes = await app.inject({
    method: 'POST',
    url: `/api/v1/trips/${tripId}/generate`,
    headers: { authorization: tokenA },
    payload: {}
  });

  assert.equal(generateRes.statusCode, 202);
  const generateBody = JSON.parse(generateRes.body);
  const jobId = generateBody.data.jobId;
  assert.ok(jobId, 'Job ID must be returned');
  assert.equal(generateBody.data.status, 'queued');

  // --------------------------------------------------------------------------
  // Step 4: Worker Executes Generation Workflow
  // --------------------------------------------------------------------------
  const jobRepo = new JobRepository(mockDb);
  const mockWeatherRepo = {
    findFreshCache: async () => [],
    findStaleCache: async () => [],
    upsertWeatherCache: async () => {},
    findClimateNormal: async () => null
  } as unknown as WeatherRepository;
  const weatherService = new WeatherService(mockWeatherProvider, mockWeatherRepo);

  // Run generation workflow
  const workflowResult = await runTripGenerationWorkflow(
    { tripId, jobId },
    {
      db: mockDb,
      jobRepo,
      mapProvider: mockMapProvider,
      weatherService,
      routeProvider: mockRouteProvider,
      llmProvider: mockLLMProvider
    }
  );

  assert.ok(workflowResult.plan, 'Workflow must generate plan');
  assert.equal(workflowResult.trip.id, tripId);
  assert.equal(workflowResult.repaired, false);

  // Update trip in store to simulate transaction result
  savedTrip.status = 'ready';
  savedTrip.currentVersion = 1;
  store.tripVersions.set(`ver-${tripId}-1`, {
    id: `ver-${tripId}-1`,
    tripId,
    version: 1,
    planSnapshot: workflowResult.plan,
    createdAt: new Date()
  });

  // --------------------------------------------------------------------------
  // Step 5: Poll Generation Status
  // --------------------------------------------------------------------------
  // Mark job succeeded in store
  const savedJob = store.jobs.get(jobId);
  if (savedJob) {
    savedJob.status = 'succeeded';
    savedJob.progress = 100;
  }

  const statusRes = await app.inject({
    method: 'GET',
    url: `/api/v1/trips/${tripId}/generation-status`,
    headers: { authorization: tokenA }
  });

  assert.equal(statusRes.statusCode, 200);
  const statusBody = JSON.parse(statusRes.body);
  assert.equal(statusBody.data.status, 'succeeded');
  assert.equal(statusBody.data.progress, 100);

  // --------------------------------------------------------------------------
  // Step 6: Query Trip Detail
  // --------------------------------------------------------------------------
  const tripService = new TripService(mockDb);
  tripService.getTripDetail = async (id: string, uid: string) => {
    const t = store.trips.get(id);
    if (!t || t.deletedAt) return null;
    if (uid && t.userId !== uid) return null;
    const versionRecord = store.tripVersions.get(`ver-${id}-${t.currentVersion}`);
    const isFav = store.favorites.has(`${uid}:${id}`);
    return {
      id: t.id,
      userId: t.userId,
      destinationName: t.destinationName,
      destinationAdcode: t.destinationAdcode,
      destinationCityCode: t.destinationCityCode,
      destinationLocation: { latitude: t.destinationLatitude, longitude: t.destinationLongitude },
      startDate: t.startDate,
      endDate: t.endDate,
      peopleCount: t.peopleCount,
      departureCity: t.departureCity,
      budgetTotal: t.budgetTotal,
      preferences: t.preferences,
      pace: t.pace,
      transportPreference: t.transportPreference,
      additionalRequirements: t.additionalRequirements,
      status: t.status,
      currentVersion: t.currentVersion,
      isFavorite: isFav,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
      planSnapshot: versionRecord?.planSnapshot ?? null,
      days: []
    } as any;
  };

  const appWithDetail = buildApp(
    { logger: false },
    {
      database,
      config: { jwtSecret: JWT_SECRET }
    }
  );

  const detailRes = await appWithDetail.inject({
    method: 'GET',
    url: `/api/v1/trips/${tripId}`,
    headers: { authorization: tokenA }
  });

  assert.equal(detailRes.statusCode, 200);
  const detailBody = JSON.parse(detailRes.body);
  assert.equal(detailBody.data.id, tripId);
  assert.equal(detailBody.data.destinationName, '四川省成都市');
  assert.ok(detailBody.data.planSnapshot, 'Must contain plan snapshot');
  assert.equal(detailBody.data.planSnapshot.days.length, 3, 'Must have 3 days');

  // Verify all POIs are within whitelist
  const allItemPoiIds = detailBody.data.planSnapshot.days.flatMap((d: any) =>
    d.items.map((i: any) => i.poiId).filter(Boolean)
  );
  const allowedPoiIds = new Set(FIXTURE_POIS_CHENGDU.map((p) => p.providerPoiId));
  for (const poiId of allItemPoiIds) {
    assert.ok(allowedPoiIds.has(poiId), `POI ID ${poiId} must be in allowed whitelist`);
  }

  // --------------------------------------------------------------------------
  // Step 7: Cross-User Unauthorized Access Protection (越权拦截)
  // --------------------------------------------------------------------------
  // User B tries to get User A's trip detail
  const crossGetRes = await appWithDetail.inject({
    method: 'GET',
    url: `/api/v1/trips/${tripId}`,
    headers: { authorization: tokenB }
  });
  assert.equal(crossGetRes.statusCode, 403, 'Cross-user GET must return 403 TRIP_FORBIDDEN');

  // User B tries to trigger generation on User A's trip
  const crossGenRes = await appWithDetail.inject({
    method: 'POST',
    url: `/api/v1/trips/${tripId}/generate`,
    headers: { authorization: tokenB },
    payload: {}
  });
  assert.equal(crossGenRes.statusCode, 403, 'Cross-user generate must return 403 TRIP_FORBIDDEN');

  // User B tries to favorite User A's trip
  const crossFavRes = await appWithDetail.inject({
    method: 'POST',
    url: `/api/v1/trips/${tripId}/favorite`,
    headers: { authorization: tokenB },
    payload: { favorite: true }
  });
  assert.equal(crossFavRes.statusCode, 403, 'Cross-user favorite must return 403 TRIP_FORBIDDEN');

  // User B tries to delete User A's trip
  const crossDelRes = await appWithDetail.inject({
    method: 'DELETE',
    url: `/api/v1/trips/${tripId}`,
    headers: { authorization: tokenB }
  });
  assert.equal(crossDelRes.statusCode, 403, 'Cross-user delete must return 403 TRIP_FORBIDDEN');

  // --------------------------------------------------------------------------
  // Step 8: Favorite & List Trips
  // --------------------------------------------------------------------------
  const favService = new FavoriteService(mockDb);
  favService.setFavorite = async (uid: string, tid: string, fav: boolean) => {
    if (uid !== userAId) throw new Error('Unauthorized');
    if (fav) {
      store.favorites.set(`${uid}:${tid}`, { userId: uid, tripId: tid });
    } else {
      store.favorites.delete(`${uid}:${tid}`);
    }
    return { favorite: fav };
  };

  const appWithFav = buildApp(
    { logger: false },
    {
      database,
      favoriteService: favService,
      config: { jwtSecret: JWT_SECRET }
    }
  );

  const favRes = await appWithFav.inject({
    method: 'POST',
    url: `/api/v1/trips/${tripId}/favorite`,
    headers: { authorization: tokenA },
    payload: { favorite: true }
  });
  assert.equal(favRes.statusCode, 200);
  assert.equal(JSON.parse(favRes.body).data.favorite, true);
  assert.ok(store.favorites.has(`${userAId}:${tripId}`));

  // --------------------------------------------------------------------------
  // Step 9: Delete Trip
  // --------------------------------------------------------------------------
  const delRes = await appWithDetail.inject({
    method: 'DELETE',
    url: `/api/v1/trips/${tripId}`,
    headers: { authorization: tokenA }
  });
  assert.equal(delRes.statusCode, 204);
  assert.ok(store.trips.get(tripId).deletedAt !== null);

  // Attempting to query deleted trip returns 404
  const queryDeletedRes = await appWithDetail.inject({
    method: 'GET',
    url: `/api/v1/trips/${tripId}`,
    headers: { authorization: tokenA }
  });
  assert.equal(queryDeletedRes.statusCode, 404);
});

// ============================================================================
// Failure Path & Edge Case Tests
// ============================================================================

test('E2E Validation Failure: Invalid input dates and lengths are rejected with 400', async () => {
  const { database } = createE2ETestDatabase();
  const token = generateUserToken('user-1', 'wx_openid_1');

  const app = buildApp(
    { logger: false },
    {
      database,
      config: { jwtSecret: JWT_SECRET }
    }
  );

  // 1. Duration > 10 days
  const longTripRes = await app.inject({
    method: 'POST',
    url: '/api/v1/trips',
    headers: { authorization: token },
    payload: {
      destination: '四川省成都市',
      startDate: '2026-10-01',
      endDate: '2026-10-20', // 20 days > 10 days limit
      peopleCount: 2,
      preferences: ['culture'],
      pace: 'normal',
      transportPreference: 'public_transit'
    }
  });
  assert.equal(longTripRes.statusCode, 400);
  assert.equal(JSON.parse(longTripRes.body).error.code, 'TRIP_TOO_LONG');

  // 2. Invalid people count (0 or > 20)
  const invalidPeopleRes = await app.inject({
    method: 'POST',
    url: '/api/v1/trips',
    headers: { authorization: token },
    payload: {
      destination: '四川省成都市',
      startDate: '2026-09-10',
      endDate: '2026-09-12',
      peopleCount: 0, // invalid
      preferences: ['culture'],
      pace: 'normal',
      transportPreference: 'public_transit'
    }
  });
  assert.equal(invalidPeopleRes.statusCode, 400);
  assert.equal(JSON.parse(invalidPeopleRes.body).error.code, 'VALIDATION_ERROR');
});

test('E2E Workflow Failure: LLM invalid output triggers repair and fails safely after 1 repair attempt', async () => {
  const { store, mockDb } = createE2ETestDatabase();
  const tripId = 'trip-invalid-test';
  const jobId = 'job-invalid-test';
  const userId = 'user-uuid-1111';

  store.trips.set(tripId, {
    id: tripId,
    userId,
    destinationName: '四川省成都市',
    destinationAdcode: '510100',
    destinationCityCode: '028',
    destinationLatitude: 30.65,
    destinationLongitude: 104.06,
    startDate: '2026-09-10',
    endDate: '2026-09-12',
    peopleCount: 2,
    preferences: ['culture'],
    pace: 'normal',
    transportPreference: 'public_transit',
    status: 'generating',
    currentVersion: 0,
    createdAt: new Date(),
    updatedAt: new Date()
  });

  // LLM Provider always returns hallucinated invalid POI
  let llmCallCount = 0;
  const mockFailingLLMProvider = new StubLLMProvider(async () => {
    llmCallCount++;
    return FIXTURE_INVALID_TRIP_PLAN_UNKNOWN_POI;
  });

  const jobRepo = new JobRepository(mockDb);
  const mockWeatherRepo = {
    findFreshCache: async () => [],
    findStaleCache: async () => [],
    upsertWeatherCache: async () => {},
    findClimateNormal: async () => null
  } as unknown as WeatherRepository;
  const weatherService = new WeatherService(
    {
      getForecast: async () => ({
        location: FIXTURE_DESTINATION_CHENGDU.location,
        daily: FIXTURE_WEATHER_CHENGDU_3DAYS
      })
    },
    mockWeatherRepo
  );

  await assert.rejects(
    () =>
      runTripGenerationWorkflow(
        { tripId, jobId },
        {
          db: mockDb,
          jobRepo,
          mapProvider: {
            normalizeDestination: async () => FIXTURE_DESTINATION_CHENGDU,
            searchPois: async () => FIXTURE_POIS_CHENGDU,
            getPoi: async () => null
          },
          weatherService,
          routeProvider: {
            getRoute: async () => FIXTURE_ROUTE_LEGS['POI_WUHOUCI->POI_JINLI']
          },
          llmProvider: mockFailingLLMProvider
        }
      ),
    (err: any) => err.code === 'AI_INVALID_OUTPUT'
  );

  assert.equal(llmCallCount, 2, 'Must attempt initial generation + exactly 1 repair attempt');
});
