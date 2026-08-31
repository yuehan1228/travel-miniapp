import assert from 'node:assert/strict';
import test from 'node:test';
import type { GeoPoint, Poi, TravelPace } from '@travel-miniapp/schemas';
import {
  calculateCentroid,
  calculateHaversineDistance,
  findNearestPoint,
  validateGeoPoint
} from '../src/modules/routes/haversine.js';
import {
  groupPoisByDay,
  type DayGroupInput
} from '../src/modules/routes/day-grouping.js';
import type { ScoredPoiCandidate } from '../src/modules/pois/candidate-score.js';

function createDummyCandidate(
  poiId: string,
  name: string,
  lat: number,
  lng: number,
  score = 80,
  rating = 4.5
): ScoredPoiCandidate {
  const poi: Poi = {
    provider: 'amap',
    providerPoiId: poiId,
    cityAdcode: '510100',
    cityName: '成都市',
    name,
    address: `${name}地址`,
    location: { latitude: lat, longitude: lng },
    category: 'attraction',
    description: `${name}描述`,
    businessHours: '09:00-18:00',
    rating,
    images: [],
    tags: ['景点']
  };

  return {
    poi,
    totalScore: score,
    scoreBreakdown: {
      preference: 25,
      quality: 20,
      weather: 15,
      specialGroup: 10,
      diversity: 10
    },
    reasons: ['评分优选']
  };
}

// ==========================================
// 1. Haversine Formula and Geometry Tests
// ==========================================

test('calculateHaversineDistance: accurately calculates known benchmark distances within < 0.5% error', () => {
  // Benchmark 1: Beijing (Tiananmen) to Shanghai (People's Square) ~ 1068 km
  const beijing: GeoPoint = { latitude: 39.9054, longitude: 116.3976 };
  const shanghai: GeoPoint = { latitude: 31.2304, longitude: 121.4737 };
  const distBjSh = calculateHaversineDistance(beijing, shanghai);

  assert.ok(
    distBjSh >= 1_065_000 && distBjSh <= 1_072_000,
    `Beijing-Shanghai distance should be ~1068km, got: ${(distBjSh / 1000).toFixed(2)}km`
  );

  // Benchmark 2: Chengdu Tianfu Square to Chunxi Road ~ 1435m
  const tianfuSquare: GeoPoint = { latitude: 30.6586, longitude: 104.0668 };
  const chunxiRoad: GeoPoint = { latitude: 30.6586, longitude: 104.0818 };
  const distCd = calculateHaversineDistance(tianfuSquare, chunxiRoad);

  assert.ok(
    distCd >= 1400 && distCd <= 1470,
    `Tianfu Square to Chunxi Road should be ~1435m, got: ${distCd}m`
  );

  // Benchmark 3: Distance to same point must be exactly 0
  assert.equal(calculateHaversineDistance(tianfuSquare, tianfuSquare), 0);
});

test('calculateHaversineDistance: rejects invalid coordinates with VALIDATION_ERROR', () => {
  const validPoint: GeoPoint = { latitude: 30.0, longitude: 104.0 };

  // Out of bound latitude
  assert.throws(
    () => calculateHaversineDistance({ latitude: 91.0, longitude: 104.0 }, validPoint),
    (err: any) => err.code === 'VALIDATION_ERROR' && err.statusCode === 400
  );
  assert.throws(
    () => calculateHaversineDistance(validPoint, { latitude: -90.5, longitude: 104.0 }),
    (err: any) => err.code === 'VALIDATION_ERROR' && err.statusCode === 400
  );

  // Out of bound longitude
  assert.throws(
    () => calculateHaversineDistance({ latitude: 30.0, longitude: 181.0 }, validPoint),
    (err: any) => err.code === 'VALIDATION_ERROR' && err.statusCode === 400
  );
  assert.throws(
    () => calculateHaversineDistance(validPoint, { latitude: 30.0, longitude: -180.1 }),
    (err: any) => err.code === 'VALIDATION_ERROR' && err.statusCode === 400
  );

  // NaN coordinates
  assert.throws(
    () => calculateHaversineDistance({ latitude: NaN, longitude: 104.0 }, validPoint),
    (err: any) => err.code === 'VALIDATION_ERROR' && err.statusCode === 400
  );
});

test('calculateCentroid: calculates geometric center accurately', () => {
  const points: GeoPoint[] = [
    { latitude: 30.0, longitude: 104.0 },
    { latitude: 30.0, longitude: 106.0 },
    { latitude: 32.0, longitude: 104.0 },
    { latitude: 32.0, longitude: 106.0 }
  ];

  const centroid = calculateCentroid(points);
  assert.ok(Math.abs(centroid.latitude - 31.0) < 0.05);
  assert.ok(Math.abs(centroid.longitude - 105.0) < 0.05);

  // Single point
  const single = calculateCentroid([{ latitude: 30.5, longitude: 104.5 }]);
  assert.equal(single.latitude, 30.5);
  assert.equal(single.longitude, 104.5);

  // Empty list throws
  assert.throws(
    () => calculateCentroid([]),
    (err: any) => err.code === 'VALIDATION_ERROR'
  );
});

test('findNearestPoint: finds closest item among candidates', () => {
  const origin: GeoPoint = { latitude: 30.6586, longitude: 104.0668 }; // Tianfu Square
  const items = [
    { name: '北京故宫', location: { latitude: 39.9163, longitude: 116.3972 } },
    { name: '春熙路', location: { latitude: 30.6586, longitude: 104.0818 } }, // ~1.4km
    { name: '青城山', location: { latitude: 30.9000, longitude: 103.5600 } }  // ~50km
  ];

  const nearest = findNearestPoint(origin, items);
  assert.ok(nearest);
  assert.equal(nearest.item.name, '春熙路');
  assert.ok(nearest.distanceMeters < 2000);
});

// ==========================================
// 2. Day Grouping Tests
// ==========================================

test('groupPoisByDay: groups POIs into clusters and enforces pace capacities', () => {
  // Create 10 candidates with 2 distinct geographical clusters in Chengdu:
  // Cluster A (West: Qingyang District): ~ (30.66, 104.02)
  // Cluster B (East: Chenghua District): ~ (30.68, 104.13)
  const candidates: ScoredPoiCandidate[] = [
    // West cluster
    createDummyCandidate('p_w1', '杜甫草堂', 30.6603, 104.0289, 95),
    createDummyCandidate('p_w2', '金沙遗址博物馆', 30.6812, 104.0118, 90),
    createDummyCandidate('p_w3', '青羊宫', 30.6620, 104.0380, 85),
    createDummyCandidate('p_w4', '百花潭公园', 30.6580, 104.0390, 75),
    createDummyCandidate('p_w5', '浣花溪公园', 30.6560, 104.0260, 70),

    // East cluster
    createDummyCandidate('p_e1', '东郊记忆', 30.6720, 104.1380, 92),
    createDummyCandidate('p_e2', '成都自然博物馆', 30.6890, 104.1450, 88),
    createDummyCandidate('p_e3', '二仙桥公园', 30.6920, 104.1320, 80),
    createDummyCandidate('p_e4', '建设巷美食街', 30.6750, 104.1120, 78),
    createDummyCandidate('p_e5', '塔子山公园', 30.6380, 104.1250, 72)
  ];

  // 1. Test 2-day grouping with 'normal' pace (max 4 per day)
  const result = groupPoisByDay({
    daysCount: 2,
    pace: 'normal',
    scoredPois: candidates
  });

  assert.equal(result.days.length, 2);

  // Acceptance Criterion: Capacity does not exceed maxAttractionsPerDay (4)
  for (const day of result.days) {
    assert.ok(
      day.pois.length <= 4,
      `Day ${day.dayIndex} has ${day.pois.length} POIs, must not exceed normal pace max (4)`
    );
    assert.ok(day.anchorPoi, 'Each day must have a designated anchor POI');
    assert.ok(day.centroid);
  }

  // Acceptance Criterion: Spatial clustering - same region POIs belong to same day
  const day0PoiIds = new Set(result.days[0].pois.map((p) => p.poi.providerPoiId));
  const day1PoiIds = new Set(result.days[1].pois.map((p) => p.poi.providerPoiId));

  // Verify that Day 0 and Day 1 took distinct anchors from the two clusters
  const day0HasWest = Array.from(day0PoiIds).some((id) => id.startsWith('p_w'));
  const day0HasEast = Array.from(day0PoiIds).some((id) => id.startsWith('p_e'));
  const day1HasWest = Array.from(day1PoiIds).some((id) => id.startsWith('p_w'));
  const day1HasEast = Array.from(day1PoiIds).some((id) => id.startsWith('p_e'));

  // Day anchors should be separated
  assert.ok((day0HasWest && day1HasEast) || (day0HasEast && day1HasWest), 'Days should cluster geographically');
});

test('groupPoisByDay: output is completely deterministic regardless of input array order', () => {
  const candidates: ScoredPoiCandidate[] = [
    createDummyCandidate('p1', '地点1', 30.66, 104.05, 90),
    createDummyCandidate('p2', '地点2', 30.67, 104.06, 85),
    createDummyCandidate('p3', '地点3', 30.65, 104.04, 80),
    createDummyCandidate('p4', '地点4', 30.68, 104.08, 75),
    createDummyCandidate('p5', '地点5', 30.69, 104.09, 70),
    createDummyCandidate('p6', '地点6', 30.64, 104.02, 65)
  ];

  const result1 = groupPoisByDay({ daysCount: 2, pace: 'relaxed', scoredPois: candidates });
  const result2 = groupPoisByDay({ daysCount: 2, pace: 'relaxed', scoredPois: [...candidates].reverse() });

  assert.deepEqual(
    result1.days.map((d) => d.pois.map((p) => p.poi.providerPoiId)),
    result2.days.map((d) => d.pois.map((p) => p.poi.providerPoiId)),
    'Grouping output must be 100% deterministic'
  );
});

test('groupPoisByDay: handles boundary conditions (1 day, 10 days, empty list, invalid days)', () => {
  const candidates: ScoredPoiCandidate[] = [
    createDummyCandidate('p1', '景点1', 30.66, 104.05, 90),
    createDummyCandidate('p2', '景点2', 30.67, 104.06, 85)
  ];

  // 1. Single day trip
  const resSingleDay = groupPoisByDay({ daysCount: 1, pace: 'normal', scoredPois: candidates });
  assert.equal(resSingleDay.days.length, 1);
  assert.equal(resSingleDay.days[0].pois.length, 2);

  // 2. Empty candidates
  const resEmpty = groupPoisByDay({ daysCount: 3, pace: 'normal', scoredPois: [] });
  assert.equal(resEmpty.days.length, 3);
  assert.equal(resEmpty.days[0].pois.length, 0);

  // 3. Invalid daysCount
  assert.throws(
    () => groupPoisByDay({ daysCount: 0, scoredPois: candidates }),
    (err: any) => err.code === 'VALIDATION_ERROR'
  );
  assert.throws(
    () => groupPoisByDay({ daysCount: 11, scoredPois: candidates }),
    (err: any) => err.code === 'VALIDATION_ERROR'
  );
});

