import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  Destination,
  Poi,
  RouteLeg,
  TripPlan,
  WeatherInfo
} from '@travel-miniapp/schemas';
import { StubLLMProvider } from '../src/providers/llm/index.js';
import {
  generateTripPlan,
  hydrateTripPlanFacts,
  mergeTripConstraints
} from '../src/modules/ai/index.js';

const mockDestination: Destination = {
  name: '成都市',
  adcode: '510100',
  cityCode: '028',
  location: { latitude: 30.5728, longitude: 104.0668 }
};

const mockPoi1: Poi = {
  provider: 'amap',
  providerPoiId: 'P001',
  cityAdcode: '510100',
  cityName: '成都市',
  name: '武侯祠博物馆',
  address: '成都市武侯区武侯祠大街231号',
  location: { latitude: 30.6425, longitude: 104.0489 },
  category: 'museum',
  description: '三国圣地',
  businessHours: '08:30-18:00',
  rating: 4.7,
  images: ['https://example.com/p1.jpg'],
  tags: ['三国', '历史', '文化'],
  sourceUpdatedAt: '2026-08-31T00:00:00Z'
};

const mockPoi2: Poi = {
  provider: 'amap',
  providerPoiId: 'P002',
  cityAdcode: '510100',
  cityName: '成都市',
  name: '锦里古街',
  address: '成都市武侯区武侯祠大街231号附1号',
  location: { latitude: 30.6438, longitude: 104.0498 },
  category: 'shopping',
  description: '古色古香的商业街区',
  businessHours: '全天开放',
  rating: 4.5,
  images: ['https://example.com/p2.jpg'],
  tags: ['民俗', '小吃', '夜景'],
  sourceUpdatedAt: '2026-08-31T00:00:00Z'
};

const mockWeatherList: WeatherInfo[] = [
  {
    date: '2026-09-01',
    weatherType: 'forecast',
    condition: '多云',
    tempMinC: 22,
    tempMaxC: 28,
    precipitationMm: 0,
    windScale: '2级',
    airQuality: '良',
    sourceName: '和风天气',
    sourceUpdatedAt: '2026-08-31T08:00:00Z',
    confidenceNote: '高精度预报'
  }
];

const mockRawModelPlan: TripPlan = {
  schemaVersion: 1,
  destination: {
    name: '虚构的成都',
    adcode: '999999',
    cityCode: '000',
    location: { latitude: 0, longitude: 0 }
  },
  startDate: '2020-01-01',
  endDate: '2020-01-01',
  peopleCount: 1,
  preferences: ['culture'],
  pace: 'normal',
  weather: [],
  accommodation: [],
  days: [
    {
      date: '2020-01-01',
      dayIndex: 1,
      weatherDate: '2020-01-01',
      summary: '探访三国文化与民俗古街',
      items: [
        {
          clientId: 'item-d1-1',
          type: 'attraction',
          poiId: 'P001',
          name: 'AI篡改的武侯祠名称',
          startTime: '09:30',
          endTime: '12:00',
          description: '参观武侯祠',
          recommendationReason: '深入了解三国历史文化',
          address: '火星街道1号',
          location: { latitude: 10, longitude: 10 },
          estimatedCostCny: 50,
          costBasis: 'model_estimate',
          businessHoursStatus: 'unknown',
          transportToNext: {
            mode: 'walk_transit',
            durationMinutes: 999,
            distanceMeters: 88888,
            source: 'route_provider'
          },
          tips: ['建议租用讲解器']
        },
        {
          clientId: 'item-d1-2',
          type: 'food',
          poiId: 'P002',
          name: 'AI篡改的锦里名称',
          startTime: '12:30',
          endTime: '14:30',
          description: '游览锦里并品尝小吃',
          recommendationReason: '体验成都传统民俗美食',
          address: '虚构地址2号',
          location: { latitude: 20, longitude: 20 },
          estimatedCostCny: 60,
          costBasis: 'model_estimate',
          businessHoursStatus: 'unknown',
          transportToNext: {
            mode: 'taxi',
            durationMinutes: 50,
            distanceMeters: 5000,
            source: 'route_provider'
          },
          tips: ['品尝三大炮和张飞牛肉']
        },
        {
          clientId: 'item-d1-3',
          type: 'attraction',
          poiId: 'UNKNOWN_POI_999',
          name: '完全虚构的未知景点',
          startTime: '15:00',
          endTime: '17:00',
          description: '模型幻觉生成的地点',
          recommendationReason: '没有事实依据',
          location: { latitude: 30.65, longitude: 104.06 },
          estimatedCostCny: 0,
          costBasis: 'model_estimate',
          businessHoursStatus: 'verified',
          tips: []
        }
      ]
    }
  ],
  budget: {
    totalEstimatedCny: 9999,
    currency: 'CNY',
    perPersonEstimatedCny: 9999,
    categories: [
      { category: '门票与游玩', estimatedCostCny: 50 },
      { category: '餐饮美食', estimatedCostCny: 120 }
    ],
    notes: ['注意随身物品']
  },
  transportation: [],
  tips: ['成都气候温和宜人'],
  dataNotices: []
};

test('hydrateTripPlanFacts: completely overwrites model-tampered facts with verified truth', () => {
  const verifiedRouteLeg: RouteLeg = {
    mode: 'walk_transit',
    durationMinutes: 5,
    distanceMeters: 350,
    source: 'route_provider'
  };

  const routeLegs = new Map<string, RouteLeg>();
  routeLegs.set('P001->P002', verifiedRouteLeg);

  const result = hydrateTripPlanFacts({
    rawPlan: mockRawModelPlan,
    destination: mockDestination,
    startDate: '2026-09-01',
    endDate: '2026-09-01',
    peopleCount: 2,
    weatherList: mockWeatherList,
    candidatePois: [mockPoi1, mockPoi2],
    routeLegs,
    transportMode: 'walk_transit'
  });

  const { plan, unknownPoiIds } = result;

  // 1. Destination & metadata restored
  assert.equal(plan.destination.name, '成都市');
  assert.equal(plan.destination.adcode, '510100');
  assert.equal(plan.startDate, '2026-09-01');
  assert.equal(plan.endDate, '2026-09-01');
  assert.equal(plan.peopleCount, 2);

  // 2. Weather grounded
  assert.equal(plan.weather.length, 1);
  assert.equal(plan.weather[0].condition, '多云');

  // 3. Item 1 POI facts ground truth
  const item1 = plan.days[0].items[0];
  assert.equal(item1.name, '武侯祠博物馆', 'Must restore real name');
  assert.equal(item1.address, '成都市武侯区武侯祠大街231号', 'Must restore real address');
  assert.deepEqual(item1.location, { latitude: 30.6425, longitude: 104.0489 }, 'Must restore real location');
  assert.equal(item1.businessHoursStatus, 'verified');

  // Route leg 1 grounded from routeLegs Map
  assert.deepEqual(item1.transportToNext, verifiedRouteLeg);

  // 4. Item 2 POI facts ground truth
  const item2 = plan.days[0].items[1];
  assert.equal(item2.name, '锦里古街');
  assert.equal(item2.address, '成都市武侯区武侯祠大街231号附1号');
  assert.deepEqual(item2.location, { latitude: 30.6438, longitude: 104.0498 });

  // Route leg 2 fallback (no verified leg in map) -> estimated distance
  assert.ok(item2.transportToNext);
  assert.equal(item2.transportToNext?.source, 'estimated_distance_only');
  assert.equal(item2.transportToNext?.durationMinutes, null);

  // 5. Last item in day has transportToNext = undefined
  const item3 = plan.days[0].items[2];
  assert.equal(item3.transportToNext, undefined);

  // 6. Unknown POI ID recorded
  assert.deepEqual(unknownPoiIds, ['UNKNOWN_POI_999']);
  assert.equal(item3.businessHoursStatus, 'unknown');

  // 7. Budget recalculation
  assert.equal(plan.budget.currency, 'CNY');
  assert.equal(plan.budget.totalEstimatedCny, 170); // 50 + 120
  assert.equal(plan.budget.perPersonEstimatedCny, 85); // 170 / 2
});

test('generateTripPlan: invokes LLM provider and returns complete execution telemetry', async () => {
  let capturedOperation = '';
  const stubProvider = new StubLLMProvider(async (input) => {
    capturedOperation = input.operation || '';
    return mockRawModelPlan;
  });

  const mergedConstraints = mergeTripConstraints(
    {
      destination: '成都市',
      startDate: '2026-09-01',
      endDate: '2026-09-01',
      peopleCount: 2,
      preferences: ['culture'],
      pace: 'normal',
      transportPreference: 'public_transit'
    },
    null
  );

  const result = await generateTripPlan(stubProvider, {
    destination: mockDestination,
    startDate: '2026-09-01',
    endDate: '2026-09-01',
    peopleCount: 2,
    mergedConstraints,
    weatherList: mockWeatherList,
    candidatePois: [mockPoi1, mockPoi2]
  });

  assert.equal(capturedOperation, 'generate_trip');
  assert.ok(result.plan);
  assert.equal(result.plan.destination.name, '成都市');
  assert.ok(result.rawPlan);
  assert.deepEqual(result.unknownPoiIds, ['UNKNOWN_POI_999']);
  assert.ok(result.usage.totalTokens > 0);
  assert.ok(result.latencyMs >= 0);
  assert.ok(result.promptVersion.includes('2026-08-31'));
});

test('hydrateTripPlanFacts: adds climate reference data notice when climate normals are used', () => {
  const climateWeather: WeatherInfo[] = [
    {
      date: '2026-10-15',
      weatherType: 'climate_reference',
      condition: '多云',
      tempMinC: 15,
      tempMaxC: 22,
      precipitationMm: 0,
      windScale: '2级',
      airQuality: '良',
      sourceName: '历史气候数据',
      sourceUpdatedAt: '2026-08-31T00:00:00Z',
      confidenceNote: '常年平均'
    }
  ];

  const result = hydrateTripPlanFacts({
    rawPlan: { ...mockRawModelPlan, days: [], dataNotices: [] },
    destination: mockDestination,
    startDate: '2026-10-15',
    endDate: '2026-10-15',
    peopleCount: 1,
    weatherList: climateWeather,
    candidatePois: []
  });

  assert.ok(
    result.plan.dataNotices.some((n) => n.type === 'weather_climate_reference'),
    'Must include weather_climate_reference notice'
  );
});

