import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import { signJwt } from '../src/modules/auth/jwt.js';
import { TripService } from '../src/modules/trips/trip.service.js';
import type { Database } from '../src/db/client.js';

test('Trip Share API: full lifecycle with creation, permissions, visitor access and revocation', async () => {
  const jwtSecret = 'test_secret_for_trip_share_suite_must_be_32_chars!';
  const ownerId = 'user-owner-123';
  const otherUserId = 'user-other-456';
  const ownerToken = signJwt({ sub: ownerId }, jwtSecret, 3600).token;
  const otherUserToken = signJwt({ sub: otherUserId }, jwtSecret, 3600).token;

  const tripsStore = new Map<string, any>();
  const tripId = 'trip-share-test-1';

  tripsStore.set(tripId, {
    id: tripId,
    userId: ownerId,
    destinationName: '成都市',
    destinationAdcode: '510100',
    destinationCityCode: '028',
    destinationLatitude: 30.659,
    destinationLongitude: 104.065,
    startDate: '2026-09-10',
    endDate: '2026-09-12',
    peopleCount: 2,
    departureCity: '北京市',
    budgetTotal: '5000.00',
    preferences: ['culture', 'food'],
    pace: 'normal',
    transportPreference: 'public_transit',
    additionalRequirements: '用户隐私备注：预算上限不能超，不吃香菜',
    status: 'ready',
    currentVersion: 1,
    shareToken: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null
  });

  const mockDbClient: any = {
    select: () => ({
      from: () => ({
        where: (condition: any) => ({
          limit: async () => {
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

            const trip = tripsStore.get(tripId);
            if (!trip || trip.deletedAt) return [];

            if (values.some((v) => typeof v === 'string' && (v.startsWith('user-') || v.startsWith('u-')))) {
              if (values.includes(trip.userId)) return [trip];
              return [];
            }
            return [trip];
          }
        })
      })
    }),
    update: () => ({
      set: (val: any) => ({
        where: () => ({
          returning: async () => {
            const trip = tripsStore.get(tripId);
            if (trip) {
              Object.assign(trip, val);
              return [trip];
            }
            return [];
          }
        })
      })
    })
  };

  const mockDb: Database = {
    db: mockDbClient,
    isReady: async () => {},
    close: async () => {}
  };

  const app = buildApp(
    {},
    {
      database: mockDb,
      config: { jwtSecret }
    }
  );

  // 1. Non-owner cannot create share token (403)
  const resForbiddenCreate = await app.inject({
    method: 'POST',
    url: `/api/v1/trips/${tripId}/share`,
    headers: { authorization: `Bearer ${otherUserToken}` }
  });
  assert.equal(resForbiddenCreate.statusCode, 403);

  // 2. Owner creates share token (200)
  const resCreateShare = await app.inject({
    method: 'POST',
    url: `/api/v1/trips/${tripId}/share`,
    headers: { authorization: `Bearer ${ownerToken}` }
  });
  assert.equal(resCreateShare.statusCode, 200);
  const shareData = resCreateShare.json().data;
  assert.ok(shareData.shareToken);
  assert.ok(shareData.shareTitle.includes('成都市'));
  assert.ok(shareData.sharePath.includes(shareData.shareToken));
  assert.ok(!shareData.sharePath.includes('jwt'));
  assert.ok(!shareData.sharePath.includes('openid'));

  const validToken = shareData.shareToken;

  // 3. Visitor with valid shareToken accesses trip (200, isOwner: false, sensitive additionalRequirements masked)
  const resVisitor = await app.inject({
    method: 'GET',
    url: `/api/v1/trips/${tripId}?shareToken=${validToken}`
  });
  assert.equal(resVisitor.statusCode, 200);
  const visitorTrip = resVisitor.json().data;
  assert.equal(visitorTrip.isOwner, false);
  assert.equal(visitorTrip.additionalRequirements, null, 'Sensitive requirements must be masked for guests');
  assert.equal(visitorTrip.shareToken, undefined, 'Share token must not be echoed in guest view');

  // 4. Access with invalid / missing token from unauthorized user (403)
  const resInvalidToken = await app.inject({
    method: 'GET',
    url: `/api/v1/trips/${tripId}?shareToken=invalid_fake_token`
  });
  assert.equal(resInvalidToken.statusCode, 403);

  // 5. Non-owner cannot revoke share token (403)
  const resForbiddenRevoke = await app.inject({
    method: 'DELETE',
    url: `/api/v1/trips/${tripId}/share`,
    headers: { authorization: `Bearer ${otherUserToken}` }
  });
  assert.equal(resForbiddenRevoke.statusCode, 403);

  // 6. Owner revokes share token (204)
  const resRevoke = await app.inject({
    method: 'DELETE',
    url: `/api/v1/trips/${tripId}/share`,
    headers: { authorization: `Bearer ${ownerToken}` }
  });
  assert.equal(resRevoke.statusCode, 204);

  // 7. Former share token is immediately invalid (403)
  const resRevokedAccess = await app.inject({
    method: 'GET',
    url: `/api/v1/trips/${tripId}?shareToken=${validToken}`
  });
  assert.equal(resRevokedAccess.statusCode, 403);
});

test('TripService.getGenerationStatus: correctly calculates retryable flag based on error classification', async () => {
  const mockDb: any = { db: {} };
  const service = new TripService(mockDb);
  const tripId = 'trip-retry-test-1';
  const userId = 'user-owner-123';

  // Mock finding trip
  (service as any).db = {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => [{ id: tripId, userId }]
        })
      })
    })
  };

  // Case 1: VALIDATION_ERROR -> retryable must be FALSE
  const mockJobRepo1: any = {
    getLatestJobByTripId: async () => ({
      id: 'job-1',
      tripId,
      status: 'failed',
      stage: 'failed',
      progress: 50,
      attempts: 1,
      errorCode: 'VALIDATION_ERROR',
      errorMessage: 'AMap invalid parameters',
      createdAt: new Date(),
      updatedAt: new Date()
    })
  };
  const status1 = await service.getGenerationStatus(userId, tripId, mockJobRepo1);
  assert.equal(status1.retryable, false, 'VALIDATION_ERROR must not be retryable');

  // Case 2: PROVIDER_ERROR -> retryable must be TRUE
  const mockJobRepo2: any = {
    getLatestJobByTripId: async () => ({
      id: 'job-2',
      tripId,
      status: 'failed',
      stage: 'failed',
      progress: 50,
      attempts: 1,
      errorCode: 'PROVIDER_ERROR',
      errorMessage: 'AMap service unavailable',
      createdAt: new Date(),
      updatedAt: new Date()
    })
  };
  const status2 = await service.getGenerationStatus(userId, tripId, mockJobRepo2);
  assert.equal(status2.retryable, true, 'PROVIDER_ERROR must be retryable');

  // Case 3: Succeeded status -> retryable must be FALSE
  const mockJobRepo3: any = {
    getLatestJobByTripId: async () => ({
      id: 'job-3',
      tripId,
      status: 'succeeded',
      stage: 'succeeded',
      progress: 100,
      attempts: 1,
      errorCode: null,
      errorMessage: null,
      createdAt: new Date(),
      updatedAt: new Date()
    })
  };
  const status3 = await service.getGenerationStatus(userId, tripId, mockJobRepo3);
  assert.equal(status3.retryable, false, 'succeeded status must not be retryable');
});

