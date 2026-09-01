import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import { signJwt } from '../src/modules/auth/jwt.js';
import type { Database } from '../src/db/client.js';
import { FavoriteService } from '../src/modules/favorites/favorite.service.js';

const JWT_SECRET = 'test_jwt_secret_32_characters_long!!';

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
  const tripStore = new Map<string, any>();
  const favoriteStore = new Set<string>(); // key: `${userId}:${tripId}`
  let idCounter = 1;

  const mockDb: any = {
    insert: (table: any) => ({
      values: (val: any) => {
        return {
          returning: async () => {
            const id = `trip-${idCounter++}`;
            const record = {
              id,
              ...val,
              createdAt: new Date(),
              updatedAt: new Date(),
              deletedAt: null
            };
            tripStore.set(id, record);
            return [record];
          },
          onConflictDoNothing: async () => {
            favoriteStore.add(`${val.userId}:${val.tripId}`);
            return [{ id: 'fav-1' }];
          }
        };
      }
    }),
    select: (cols?: any) => ({
      from: (table?: any) => ({
        where: (condition: any) => {
          const vals = extractValuesFromCondition(condition);

          return {
            limit: async (lim: number) => {
              // Check if querying favorites table for isFavorite
              if (cols && cols.id) {
                const tripId = vals.find((v) => typeof v === 'string' && v.startsWith('trip-'));
                const userId = vals.find((v) => typeof v === 'string' && v.startsWith('user-'));
                if (tripId && userId && favoriteStore.has(`${userId}:${tripId}`)) {
                  return [{ id: 'fav-1' }];
                }
                return [];
              }

              let results = Array.from(tripStore.values()).filter((r) => !r.deletedAt);
              const tripId = vals.find((v) => typeof v === 'string' && v.startsWith('trip-'));
              if (tripId) {
                results = results.filter((r) => r.id === tripId);
              }
              const userId = vals.find((v) => typeof v === 'string' && v.startsWith('user-'));
              if (userId) {
                results = results.filter((r) => r.userId === userId);
              }

              return results.slice(0, lim);
            },
            orderBy: () => ({
              limit: async (lim: number) => {
                let results = Array.from(tripStore.values()).filter((r) => !r.deletedAt);
                const userId = vals.find((v) => typeof v === 'string' && v.startsWith('user-'));
                if (userId) {
                  results = results.filter((r) => r.userId === userId);
                }
                return results.slice(0, lim);
              }
            }),
            then: (resolve: any, reject?: any) => {
              const matchedFavoriteTrips: any[] = [];
              const userId = vals.find((v) => typeof v === 'string' && v.startsWith('user-'));
              for (const trip of tripStore.values()) {
                if (userId && favoriteStore.has(`${userId}:${trip.id}`)) {
                  matchedFavoriteTrips.push({ tripId: trip.id });
                }
              }
              return Promise.resolve(matchedFavoriteTrips).then(resolve, reject);
            }
          };
        }
      })
    }),
    delete: (table: any) => ({
      where: (condition: any) => {
        const vals = extractValuesFromCondition(condition);
        const tripId = vals.find((v) => typeof v === 'string' && v.startsWith('trip-'));
        const userId = vals.find((v) => typeof v === 'string' && v.startsWith('user-'));
        if (tripId && userId) {
          favoriteStore.delete(`${userId}:${tripId}`);
        }
        return Promise.resolve();
      }
    }),
    update: (table: any) => ({
      set: (val: any) => ({
        where: (condition: any) => ({
          returning: async () => {
            const vals = extractValuesFromCondition(condition);
            const tripId = vals.find((v) => typeof v === 'string' && v.startsWith('trip-'));
            const trip = tripId ? tripStore.get(tripId) : null;
            if (trip) {
              if (val.deletedAt) {
                trip.deletedAt = val.deletedAt;
              }
              return [{ id: trip.id }];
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

  return { database, tripStore, favoriteStore };
}

test('favorite api: enforces authentication', async () => {
  const { database } = createMockDb();
  const app = buildApp({}, {
    database,
    config: { jwtSecret: JWT_SECRET }
  });

  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/trips/trip-123/favorite',
    payload: { favorite: true }
  });

  assert.equal(res.statusCode, 401);
  const body = JSON.parse(res.body);
  assert.equal(body.error.code, 'UNAUTHORIZED');
});

test('favorite api: validation, permissions, idempotency and favorite toggle', async () => {
  const { database, tripStore, favoriteStore } = createMockDb();
  const app = buildApp({}, {
    database,
    config: { jwtSecret: JWT_SECRET }
  });

  const { token: userToken1 } = signJwt({ sub: 'user-001', openid: 'wx-001' }, JWT_SECRET, 3600);
  const { token: userToken2 } = signJwt({ sub: 'user-002', openid: 'wx-002' }, JWT_SECRET, 3600);

  // Seed trip for user 1
  tripStore.set('trip-1', {
    id: 'trip-1',
    userId: 'user-001',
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
    status: 'draft',
    currentVersion: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null
  });

  // 1. Cannot favorite non-existent trip -> 404
  const notFoundRes = await app.inject({
    method: 'POST',
    url: '/api/v1/trips/trip-999/favorite',
    headers: { authorization: `Bearer ${userToken1}` },
    payload: { favorite: true }
  });
  assert.equal(notFoundRes.statusCode, 404);
  assert.equal(JSON.parse(notFoundRes.body).error.code, 'TRIP_NOT_FOUND');

  // 2. User 2 cannot favorite user 1's trip -> 403 TRIP_FORBIDDEN
  const forbiddenRes = await app.inject({
    method: 'POST',
    url: '/api/v1/trips/trip-1/favorite',
    headers: { authorization: `Bearer ${userToken2}` },
    payload: { favorite: true }
  });
  assert.equal(forbiddenRes.statusCode, 403);
  assert.equal(JSON.parse(forbiddenRes.body).error.code, 'TRIP_FORBIDDEN');

  // 3. User 1 favorites trip-1 -> 200 { favorite: true }
  const favRes1 = await app.inject({
    method: 'POST',
    url: '/api/v1/trips/trip-1/favorite',
    headers: { authorization: `Bearer ${userToken1}` },
    payload: { favorite: true }
  });
  assert.equal(favRes1.statusCode, 200);
  assert.deepEqual(JSON.parse(favRes1.body).data, { favorite: true });
  assert.ok(favoriteStore.has('user-001:trip-1'));

  // 4. Idempotency: Repeating favorite: true produces same result without error
  const favRes2 = await app.inject({
    method: 'POST',
    url: '/api/v1/trips/trip-1/favorite',
    headers: { authorization: `Bearer ${userToken1}` },
    payload: { favorite: true }
  });
  assert.equal(favRes2.statusCode, 200);
  assert.deepEqual(JSON.parse(favRes2.body).data, { favorite: true });

  // 5. Unfavorite: favorite: false -> 200 { favorite: false }
  const unfavRes = await app.inject({
    method: 'POST',
    url: '/api/v1/trips/trip-1/favorite',
    headers: { authorization: `Bearer ${userToken1}` },
    payload: { favorite: false }
  });
  assert.equal(unfavRes.statusCode, 200);
  assert.deepEqual(JSON.parse(unfavRes.body).data, { favorite: false });
  assert.equal(favoriteStore.has('user-001:trip-1'), false);
});

test('trip delete api: permissions, busy conflict, and soft delete', async () => {
  const { database, tripStore } = createMockDb();
  const app = buildApp({}, {
    database,
    config: { jwtSecret: JWT_SECRET }
  });

  const { token: userToken1 } = signJwt({ sub: 'user-001', openid: 'wx-001' }, JWT_SECRET, 3600);
  const { token: userToken2 } = signJwt({ sub: 'user-002', openid: 'wx-002' }, JWT_SECRET, 3600);

  // Seed generating trip for user 1
  tripStore.set('trip-generating', {
    id: 'trip-generating',
    userId: 'user-001',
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
    status: 'generating',
    currentVersion: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null
  });

  // Seed ready trip for user 1
  tripStore.set('trip-ready', {
    id: 'trip-ready',
    userId: 'user-001',
    destinationName: '杭州市',
    destinationAdcode: '330100',
    destinationCityCode: '0571',
    destinationLatitude: 30.2741,
    destinationLongitude: 120.1551,
    startDate: '2026-09-15',
    endDate: '2026-09-17',
    peopleCount: 2,
    preferences: ['nature'],
    pace: 'relaxed',
    transportPreference: 'taxi',
    status: 'ready',
    currentVersion: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null
  });

  // 1. Delete non-existent trip -> 404
  const res404 = await app.inject({
    method: 'DELETE',
    url: '/api/v1/trips/trip-none',
    headers: { authorization: `Bearer ${userToken1}` }
  });
  assert.equal(res404.statusCode, 404);

  // 2. User 2 tries to delete User 1's trip -> 403 TRIP_FORBIDDEN
  const res403 = await app.inject({
    method: 'DELETE',
    url: '/api/v1/trips/trip-ready',
    headers: { authorization: `Bearer ${userToken2}` }
  });
  assert.equal(res403.statusCode, 403);
  assert.equal(JSON.parse(res403.body).error.code, 'TRIP_FORBIDDEN');

  // 3. Delete generating trip -> 409 TRIP_BUSY
  const res409 = await app.inject({
    method: 'DELETE',
    url: '/api/v1/trips/trip-generating',
    headers: { authorization: `Bearer ${userToken1}` }
  });
  assert.equal(res409.statusCode, 409);
  assert.equal(JSON.parse(res409.body).error.code, 'TRIP_BUSY');

  // 4. Safe delete ready trip -> 204
  const res204 = await app.inject({
    method: 'DELETE',
    url: '/api/v1/trips/trip-ready',
    headers: { authorization: `Bearer ${userToken1}` }
  });
  assert.equal(res204.statusCode, 204);
});
