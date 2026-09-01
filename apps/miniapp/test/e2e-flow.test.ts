import assert from 'node:assert/strict';
import test from 'node:test';
import Taro from '@tarojs/taro';
import { clearSession, getSession, login } from '../src/services/auth.ts';
import {
  createTripDraft,
  getTripDetail,
  listUserTrips,
  toggleFavorite,
  deleteTrip
} from '../src/services/trip.ts';
import { startTripGeneration, getGenerationStatus } from '../src/services/generation.ts';

function mockTaroEnvironment() {
  const tripStore = new Map<string, any>();
  const favStore = new Set<string>();
  const localStorage = new Map<string, any>();
  let generationCount = 0;

  const mockRequest = async (options: any) => {
    const { url, method = 'GET', data, header = {} } = options;

    // 1. POST /api/v1/auth/wechat/login
    if (url.includes('/auth/wechat/login') && method === 'POST') {
      return {
        statusCode: 200,
        data: {
          data: {
            token: 'mock_jwt_token_for_client_e2e_test',
            expiresAt: new Date(Date.now() + 3600000).toISOString(),
            user: {
              id: 'client-user-1',
              nickname: 'Client Tester'
            }
          },
          requestId: 'req-login-1'
        }
      };
    }

    // Auth check
    const authHeader = header['authorization'] || header['Authorization'];
    if (!authHeader && !url.includes('/login')) {
      return {
        statusCode: 401,
        data: { error: { code: 'UNAUTHORIZED', message: 'Auth required' } }
      };
    }

    // 2. POST /api/v1/trips
    if (url.endsWith('/trips') && method === 'POST') {
      const id = `trip-client-${Date.now()}`;
      const trip = {
        id,
        userId: 'client-user-1',
        destinationName: data.destination,
        destinationAdcode: '510100',
        destinationCityCode: '028',
        destinationLatitude: 30.65,
        destinationLongitude: 104.06,
        startDate: data.startDate,
        endDate: data.endDate,
        peopleCount: data.peopleCount,
        preferences: data.preferences,
        pace: data.pace,
        transportPreference: data.transportPreference,
        status: 'draft',
        currentVersion: 0,
        isFavorite: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      tripStore.set(id, trip);
      return {
        statusCode: 201,
        data: { data: trip, requestId: 'req-create-1' }
      };
    }

    // 3. POST /api/v1/trips/:id/generate
    if (url.includes('/generate') && method === 'POST') {
      const id = url.split('/trips/')[1].split('/generate')[0];
      const trip = tripStore.get(id);
      if (trip) {
        trip.status = 'generating';
      }
      generationCount = 0;
      return {
        statusCode: 202,
        data: { data: { jobId: 'job-client-1', status: 'queued' }, requestId: 'req-gen-1' }
      };
    }

    // 4. GET /api/v1/trips/:id/generation-status
    if (url.includes('/generation-status') && method === 'GET') {
      generationCount++;
      if (generationCount === 1) {
        return {
          statusCode: 200,
          data: {
            data: {
              jobId: 'job-client-1',
              status: 'running',
              stage: 'searching_pois',
              progress: 45
            },
            requestId: 'req-stat-1'
          }
        };
      }

      const id = url.split('/trips/')[1].split('/generation-status')[0];
      const trip = tripStore.get(id);
      if (trip) {
        trip.status = 'ready';
        trip.currentVersion = 1;
      }
      return {
        statusCode: 200,
        data: {
          data: {
            jobId: 'job-client-1',
            status: 'succeeded',
            stage: 'validating_saving',
            progress: 100
          },
          requestId: 'req-stat-2'
        }
      };
    }

    // 5. GET /api/v1/trips/:id
    if (url.includes('/trips/') && method === 'GET') {
      const id = url.split('/trips/')[1];
      const trip = tripStore.get(id);
      if (!trip) {
        return { statusCode: 404, data: { error: { code: 'TRIP_NOT_FOUND', message: 'Not found' } } };
      }
      return {
        statusCode: 200,
        data: {
          data: {
            ...trip,
            isFavorite: favStore.has(id),
            planSnapshot: {
              destination: { name: trip.destinationName },
              startDate: trip.startDate,
              endDate: trip.endDate,
              days: [{ dayIndex: 1, date: trip.startDate, summary: 'Day 1', items: [] }]
            },
            days: []
          },
          requestId: 'req-detail-1'
        }
      };
    }

    // 6. POST /api/v1/trips/:id/favorite
    if (url.includes('/favorite') && method === 'POST') {
      const id = url.split('/trips/')[1].split('/favorite')[0];
      if (data.favorite) {
        favStore.add(id);
      } else {
        favStore.delete(id);
      }
      return {
        statusCode: 200,
        data: { data: { favorite: data.favorite }, requestId: 'req-fav-1' }
      };
    }

    // 7. GET /trips
    if (url.includes('/trips') && !url.includes('/trips/') && method === 'GET') {
      const all = Array.from(tripStore.values());
      return {
        statusCode: 200,
        data: { data: { items: all, nextCursor: null }, requestId: 'req-list-1' }
      };
    }

    // 8. DELETE /api/v1/trips/:id
    if (url.includes('/trips/') && method === 'DELETE') {
      const id = url.split('/trips/')[1];
      tripStore.delete(id);
      return {
        statusCode: 204,
        data: null
      };
    }

    return { statusCode: 404, data: { error: { code: 'NOT_FOUND' } } };
  };

  Taro.request = mockRequest as any;
  Taro.login = (async () => ({ code: 'client_code_123', errMsg: 'login:ok' })) as any;
  Taro.setStorageSync = (key: string, val: any) => localStorage.set(key, val);
  Taro.getStorageSync = (key: string) => localStorage.get(key) ?? null;
  Taro.removeStorageSync = (key: string) => localStorage.delete(key);
}

test('Miniapp Client E2E Flow: Login -> Create Draft -> Start Gen -> Poll Status -> Detail -> Fav -> Delete', async () => {
  mockTaroEnvironment();
  clearSession();

  // 1. Login
  const token = await login();
  assert.equal(token, 'mock_jwt_token_for_client_e2e_test');
  const session = getSession();
  assert.ok(session?.token);
  assert.equal(session.user.id, 'client-user-1');

  // 2. Create Trip Draft
  const createdTrip = await createTripDraft({
    destination: '四川省成都市',
    startDate: '2026-09-10',
    endDate: '2026-09-12',
    peopleCount: 2,
    preferences: ['culture', 'food'],
    pace: 'normal',
    transportPreference: 'public_transit'
  });
  assert.ok(createdTrip.id);
  assert.equal(createdTrip.status, 'draft');

  // 3. Start Generation
  const genStart = await startTripGeneration(createdTrip.id);
  assert.equal(genStart.status, 'queued');

  // 4. Poll Status
  const runningStatus = await getGenerationStatus(createdTrip.id);
  assert.equal(runningStatus.status, 'running');
  assert.equal(runningStatus.progress, 45);

  const completedStatus = await getGenerationStatus(createdTrip.id);
  assert.equal(completedStatus.status, 'succeeded');
  assert.equal(completedStatus.progress, 100);

  // 5. Get Detail
  const detail = await getTripDetail(createdTrip.id);
  assert.equal(detail.id, createdTrip.id);
  assert.equal(detail.status, 'ready');
  assert.equal(detail.currentVersion, 1);

  // 6. Toggle Favorite
  const favResult = await toggleFavorite(createdTrip.id, true);
  assert.equal(favResult.favorite, true);

  // 7. List Trips (Filtered by favorite)
  const tripList = await listUserTrips({ favorite: true });
  assert.equal(tripList.items.length, 1);

  // 8. Delete Trip
  await deleteTrip(createdTrip.id);

  // 9. Verify deleted trip returns error
  await assert.rejects(
    () => getTripDetail(createdTrip.id),
    (err: any) => err.code === 'TRIP_NOT_FOUND' || err.statusCode === 404
  );
});
