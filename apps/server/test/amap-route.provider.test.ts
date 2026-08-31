import assert from 'node:assert/strict';
import test from 'node:test';
import type { RouteInput, TransportMode } from '@travel-miniapp/schemas';
import {
  AMapRouteProvider,
  getAmapRouteConfig
} from '../src/providers/route/route-provider.js';

// Setup Mock Fetch Server
function createMockFetch(
  handler: (url: string) => { status?: number; body: Record<string, unknown> }
) {
  return (async (url: string | URL | Request) => {
    const urlStr = url.toString();
    const res = handler(urlStr);
    const statusCode = res.status ?? 200;
    return {
      ok: statusCode >= 200 && statusCode < 300,
      status: statusCode,
      json: async () => res.body
    } as Response;
  }) as typeof fetch;
}

const origin = { latitude: 30.6586, longitude: 104.0668 }; // Chengdu Tianfu Square
const destination = { latitude: 30.6586, longitude: 104.0818 }; // Chunxi Road

// ==========================================
// 1. Route Mode Config Tests
// ==========================================

test('getAmapRouteConfig: maps all 4 transport preferences to correct AMap endpoints and strategies', () => {
  const modes: TransportMode[] = ['walk_transit', 'public_transit', 'taxi', 'driving'];

  const walkConfig = getAmapRouteConfig('walk_transit');
  assert.equal(walkConfig.path, '/v3/direction/walking');
  assert.equal(walkConfig.requiresCity, false);

  const transitConfig = getAmapRouteConfig('public_transit');
  assert.equal(transitConfig.path, '/v3/direction/transit/integrated');
  assert.equal(transitConfig.strategy, '0');
  assert.equal(transitConfig.requiresCity, true);

  const taxiConfig = getAmapRouteConfig('taxi');
  assert.equal(taxiConfig.path, '/v3/direction/driving');
  assert.equal(taxiConfig.strategy, '0');
  assert.equal(taxiConfig.requiresCity, false);

  const drivingConfig = getAmapRouteConfig('driving');
  assert.equal(drivingConfig.path, '/v3/direction/driving');
  assert.equal(drivingConfig.strategy, '0');
  assert.equal(drivingConfig.requiresCity, false);
});

// ==========================================
// 2. AMapRouteProvider Successful Responses & Unit Conversions
// ==========================================

test('AMapRouteProvider.getRoute: handles walking route and converts seconds to minutes correctly', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = createMockFetch((url) => {
      assert.ok(url.includes('/v3/direction/walking'));
      assert.ok(url.includes('origin=104.066800%2C30.658600') || url.includes('origin=104.066800,30.658600'));
      assert.ok(url.includes('destination=104.081800%2C30.658600') || url.includes('destination=104.081800,30.658600'));
      assert.ok(url.includes('key=test_route_key'));

      return {
        body: {
          status: '1',
          info: 'OK',
          infocode: '10000',
          count: '1',
          route: {
            paths: [
              {
                distance: '1435',
                duration: '1200' // 1200 seconds = 20 minutes
              }
            ]
          }
        }
      };
    });

    const provider = new AMapRouteProvider({ apiKey: 'test_route_key' });
    const leg = await provider.getRoute({
      origin,
      destination,
      mode: 'walk_transit',
      cityCode: '028'
    });

    assert.equal(leg.mode, 'walk_transit');
    assert.equal(leg.distanceMeters, 1435);
    assert.equal(leg.durationMinutes, 20);
    // Acceptance criteria: Provider route MUST have source 'route_provider', not 'estimated_distance_only'
    assert.equal(leg.source, 'route_provider');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('AMapRouteProvider.getRoute: handles public_transit and requires cityCode', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = createMockFetch((url) => {
      assert.ok(url.includes('/v3/direction/transit/integrated'));
      assert.ok(url.includes('city=028'));
      assert.ok(url.includes('cityd=028'));

      return {
        body: {
          status: '1',
          info: 'OK',
          infocode: '10000',
          count: '1',
          route: {
            distance: '5200',
            transits: [
              {
                distance: '5200',
                duration: '1500' // 1500 seconds = 25 minutes
              }
            ]
          }
        }
      };
    });

    const provider = new AMapRouteProvider({ apiKey: 'test_route_key' });

    // 1. Missing cityCode throws VALIDATION_ERROR
    await assert.rejects(
      provider.getRoute({
        origin,
        destination,
        mode: 'public_transit',
        cityCode: ''
      }),
      (err: any) => err.code === 'VALIDATION_ERROR' && err.statusCode === 400
    );

    // 2. Valid transit request
    const leg = await provider.getRoute({
      origin,
      destination,
      mode: 'public_transit',
      cityCode: '028'
    });

    assert.equal(leg.mode, 'public_transit');
    assert.equal(leg.distanceMeters, 5200);
    assert.equal(leg.durationMinutes, 25);
    assert.equal(leg.source, 'route_provider');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('AMapRouteProvider.getRoute: handles taxi and driving modes with correct rounding', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = createMockFetch((url) => {
      assert.ok(url.includes('/v3/direction/driving'));

      return {
        body: {
          status: '1',
          info: 'OK',
          infocode: '10000',
          route: {
            paths: [
              {
                distance: '3800',
                duration: '450' // 450 seconds = 7.5 minutes -> rounds to 8 minutes
              }
            ]
          }
        }
      };
    });

    const provider = new AMapRouteProvider({ apiKey: 'test_route_key' });
    const leg = await provider.getRoute({
      origin,
      destination,
      mode: 'taxi',
      cityCode: '028'
    });

    assert.equal(leg.mode, 'taxi');
    assert.equal(leg.distanceMeters, 3800);
    assert.equal(leg.durationMinutes, 8);
    assert.equal(leg.source, 'route_provider');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// ==========================================
// 3. Error Handling and Mapping Tests
// ==========================================

test('AMapRouteProvider.getRoute: maps upstream error codes properly', async () => {
  const originalFetch = globalThis.fetch;

  const testErrorCases = [
    {
      body: { status: '0', info: 'INVALID_USER_KEY', infocode: '10001' },
      expectedCode: 'UNAUTHORIZED',
      expectedStatus: 502
    },
    {
      body: { status: '0', info: 'USER_DAILY_QUERY_OVER_LIMIT', infocode: '10044' },
      expectedCode: 'PROVIDER_QUOTA_EXCEEDED',
      expectedStatus: 429
    },
    {
      body: { status: '0', info: 'INVALID_PARAMS', infocode: '20000' },
      expectedCode: 'VALIDATION_ERROR',
      expectedStatus: 400
    },
    {
      body: { status: '0', info: 'NO_ROUTE', infocode: '30000' },
      expectedCode: 'ROUTE_UNAVAILABLE',
      expectedStatus: 503
    }
  ];

  try {
    for (const testCase of testErrorCases) {
      globalThis.fetch = createMockFetch(() => ({ body: testCase.body }));
      const provider = new AMapRouteProvider({ apiKey: 'test_key' });

      await assert.rejects(
        provider.getRoute({
          origin,
          destination,
          mode: 'walk_transit',
          cityCode: '028'
        }),
        (err: any) => err.code === testCase.expectedCode && err.statusCode === testCase.expectedStatus
      );
    }

    // Empty route / transits
    globalThis.fetch = createMockFetch(() => ({
      body: { status: '1', info: 'OK', infocode: '10000', route: { transits: [] } }
    }));
    const provider = new AMapRouteProvider({ apiKey: 'test_key' });
    await assert.rejects(
      provider.getRoute({
        origin,
        destination,
        mode: 'public_transit',
        cityCode: '028'
      }),
      (err: any) => err.code === 'ROUTE_UNAVAILABLE' && err.statusCode === 503
    );

    // HTTP 500 error
    globalThis.fetch = createMockFetch(() => ({
      status: 500,
      body: { error: 'Internal Server Error' }
    }));
    await assert.rejects(
      provider.getRoute({
        origin,
        destination,
        mode: 'driving',
        cityCode: '028'
      }),
      (err: any) => err.code === 'PROVIDER_ERROR' && err.statusCode === 503
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

