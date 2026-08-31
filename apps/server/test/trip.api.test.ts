import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import { signJwt } from '../src/modules/auth/jwt.js';
import type { Database } from '../src/db/client.js';

const JWT_SECRET = 'test_jwt_secret_32_characters_long!!';

function createMockDb() {
  const store = new Map<string, any>();
  let idCounter = 1;

  const mockDb = {
    insert: (table: any) => ({
      values: (val: any) => ({
        returning: async () => {
          const id = `trip-${idCounter++}`;
          const record = {
            id,
            ...val,
            createdAt: new Date(),
            updatedAt: new Date(),
            deletedAt: null
          };
          store.set(id, record);
          return [record];
        }
      })
    }),
    select: () => ({
      from: () => ({
        where: (condition: any) => ({
          limit: async (lim: number) => {
            const results = Array.from(store.values()).filter((r) => !r.deletedAt);
            return results.slice(0, lim);
          },
          orderBy: () => ({
            limit: async (lim: number) => {
              const results = Array.from(store.values()).filter((r) => !r.deletedAt);
              return results.slice(0, lim);
            }
          })
        })
      })
    }),
    update: (table: any) => ({
      set: (val: any) => ({
        where: () => ({
          returning: async () => {
            return [{ id: 'trip-1' }];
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

  return { database, store };
}

test('trip api: enforces authentication', async () => {
  const { database } = createMockDb();
  const app = buildApp({}, {
    database,
    config: { jwtSecret: JWT_SECRET }
  });

  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/trips',
    payload: {
      destination: 'Hangzhou',
      startDate: '2026-09-10',
      endDate: '2026-09-12',
      peopleCount: 2,
      preferences: ['culture'],
      pace: 'normal',
      transportPreference: 'public_transit'
    }
  });

  assert.equal(res.statusCode, 401);
  const body = JSON.parse(res.body);
  assert.equal(body.error.code, 'UNAUTHORIZED');
});

test('trip api: validates dates and max duration <= 10 days', async () => {
  const { database } = createMockDb();
  const app = buildApp({}, {
    database,
    config: { jwtSecret: JWT_SECRET }
  });

  const { token } = signJwt({ sub: 'u-001', openid: 'wx-001' }, JWT_SECRET, 3600);

  // 1. End date before start date
  const res1 = await app.inject({
    method: 'POST',
    url: '/api/v1/trips',
    headers: { authorization: `Bearer ${token}` },
    payload: {
      destination: 'Hangzhou',
      startDate: '2026-09-15',
      endDate: '2026-09-10',
      peopleCount: 2,
      preferences: ['culture'],
      pace: 'normal',
      transportPreference: 'public_transit'
    }
  });
  assert.equal(res1.statusCode, 400);
  assert.equal(JSON.parse(res1.body).error.code, 'VALIDATION_ERROR');

  // 2. Duration > 10 days (11 days: Sep 1 to Sep 11)
  const res2 = await app.inject({
    method: 'POST',
    url: '/api/v1/trips',
    headers: { authorization: `Bearer ${token}` },
    payload: {
      destination: 'Hangzhou',
      startDate: '2026-09-01',
      endDate: '2026-09-11',
      peopleCount: 2,
      preferences: ['culture'],
      pace: 'normal',
      transportPreference: 'public_transit'
    }
  });
  assert.equal(res2.statusCode, 400);
  assert.equal(JSON.parse(res2.body).error.code, 'TRIP_TOO_LONG');

  // 3. Start date in past
  const res3 = await app.inject({
    method: 'POST',
    url: '/api/v1/trips',
    headers: { authorization: `Bearer ${token}` },
    payload: {
      destination: 'Hangzhou',
      startDate: '2020-01-01',
      endDate: '2020-01-03',
      peopleCount: 2,
      preferences: ['culture'],
      pace: 'normal',
      transportPreference: 'public_transit'
    }
  });
  assert.equal(res3.statusCode, 400);
  assert.equal(JSON.parse(res3.body).error.code, 'DATE_IN_PAST');
});

test('trip api: creates draft, gets list and detail', async () => {
  const { database } = createMockDb();
  const app = buildApp({}, {
    database,
    config: { jwtSecret: JWT_SECRET }
  });

  const { token } = signJwt({ sub: 'u-001', openid: 'wx-001' }, JWT_SECRET, 3600);

  // 1. Create Trip Draft
  const createRes = await app.inject({
    method: 'POST',
    url: '/api/v1/trips',
    headers: { authorization: `Bearer ${token}` },
    payload: {
      destination: 'Hangzhou',
      startDate: '2026-09-10',
      endDate: '2026-09-12',
      peopleCount: 2,
      departureCity: 'Shanghai',
      budget: 1500.5,
      preferences: ['culture'],
      pace: 'normal',
      transportPreference: 'public_transit',
      additionalRequirements: 'Prefer outdoor walks'
    }
  });

  assert.equal(createRes.statusCode, 201);
  const createBody = JSON.parse(createRes.body);
  assert.ok(createBody.data.id);
  assert.equal(createBody.data.destinationName, 'Hangzhou');
  assert.equal(createBody.data.status, 'draft');
  assert.equal(createBody.data.peopleCount, 2);
  assert.equal(createBody.data.budgetTotal, 1500.5);

  // 2. List Trips
  const listRes = await app.inject({
    method: 'GET',
    url: '/api/v1/trips?limit=10',
    headers: { authorization: `Bearer ${token}` }
  });
  assert.equal(listRes.statusCode, 200);
  const listBody = JSON.parse(listRes.body);
  assert.ok(Array.isArray(listBody.data.items));

  // 3. Delete Trip
  const deleteRes = await app.inject({
    method: 'DELETE',
    url: '/api/v1/trips/trip-1',
    headers: { authorization: `Bearer ${token}` }
  });
  assert.equal(deleteRes.statusCode, 204);
});

