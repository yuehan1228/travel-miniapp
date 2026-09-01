import assert from 'node:assert/strict';
import test from 'node:test';
import type { GeoPoint, RouteInput, RouteLeg } from '@travel-miniapp/schemas';
import { planDayRouteOrder } from '../src/modules/routes/day-route-planner.js';
import { RouteService } from '../src/modules/routes/route.service.js';
import type { RouteProvider } from '../src/providers/route/route-provider.js';

test('day-route-planner: orders points greedily and eliminates zigzagging', () => {
  // 4 points in Chengdu roughly along a west-to-east axis
  const pWest = { id: 'west', location: { latitude: 30.650, longitude: 104.030 } };
  const pMidWest = { id: 'mid-west', location: { latitude: 30.652, longitude: 104.050 } };
  const pMidEast = { id: 'mid-east', location: { latitude: 30.655, longitude: 104.070 } };
  const pEast = { id: 'east', location: { latitude: 30.658, longitude: 104.090 } };

  // Shuffled with intentional cross-crossing (West -> East -> MidWest -> MidEast)
  const disordered = [pWest, pEast, pMidWest, pMidEast];

  const ordered = planDayRouteOrder({
    items: disordered,
    startLocation: pWest.location
  });

  assert.equal(ordered.length, 4);
  assert.equal(ordered[0].id, 'west');
  assert.equal(ordered[1].id, 'mid-west');
  assert.equal(ordered[2].id, 'mid-east');
  assert.equal(ordered[3].id, 'east');
});

test('route.service: queries provider for adjacent edges only and falls back gracefully', async () => {
  const calledRoutes: RouteInput[] = [];

  const mockProvider: RouteProvider = {
    async getRoute(input: RouteInput): Promise<RouteLeg> {
      calledRoutes.push(input);
      if (input.cityCode === 'FAIL') {
        throw new Error('Provider network failure');
      }
      return {
        mode: input.mode,
        durationMinutes: 15,
        distanceMeters: 3500,
        source: 'route_provider'
      };
    }
  };

  const points = [
    { id: 'A', location: { latitude: 30.650, longitude: 104.040 } },
    { id: 'B', location: { latitude: 30.655, longitude: 104.060 } },
    { id: 'C', location: { latitude: 30.660, longitude: 104.080 } }
  ];

  // 1. Successful provider queries: N-1 = 2 edges
  const service = new RouteService(mockProvider);
  const legs = await service.calculateAdjacentRouteLegs(points, 'public_transit', '028');

  assert.equal(calledRoutes.length, 2);
  assert.equal(legs.size, 2);
  const legAB = legs.get('A->B');
  assert.ok(legAB);
  assert.equal(legAB.source, 'route_provider');
  assert.equal(legAB.durationMinutes, 15);

  // 2. Fallback when provider fails: source=estimated_distance_only, durationMinutes=null
  const failingService = new RouteService(mockProvider);
  const fallbackLegs = await failingService.calculateAdjacentRouteLegs(points, 'taxi', 'FAIL');

  assert.equal(fallbackLegs.size, 2);
  const fallbackAB = fallbackLegs.get('A->B');
  assert.ok(fallbackAB);
  assert.equal(fallbackAB.source, 'estimated_distance_only');
  assert.equal(fallbackAB.durationMinutes, null);
  assert.ok(fallbackAB.distanceMeters > 0);
});

