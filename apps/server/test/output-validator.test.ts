import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  Destination,
  Poi,
  TripPlan,
  WeatherInfo
} from '@travel-miniapp/schemas';
import { AppError } from '../src/errors.js';
import { StubLLMProvider } from '../src/providers/llm/index.js';
import {
  buildTripRepairPrompt,
  generateAndValidateTripPlan,
  mergeTripConstraints,
  validateAiTripOutput
} from '../src/modules/ai/index.js';

const mockDestination: Destination = {
  name: '成都市',
  adcode: '510100',
  cityCode: '028',
  location: { latitude: 30.5728, longitude: 104.0668 }
};

const mockPoi1: Poi = {
  provider: 'amap',
  providerPoiId: 'POI_001',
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
  providerPoiId: 'POI_002',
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

const mockPoi3: Poi = {
  provider: 'amap',
  providerPoiId: 'POI_003',
  cityAdcode: '510100',
  cityName: '成都市',
  name: '杜甫草堂',
  address: '成都市青羊区青华路37号',
  location: { latitude: 30.6601, longitude: 104.0278 },
  category: 'museum',
  description: '唐代诗人杜甫故居',
  businessHours: '09:00-18:00',
  rating: 4.6,
  images: ['https://example.com/p3.jpg'],
  tags: ['诗歌', '园林'],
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

const mockValidPlan: TripPlan = {
  schemaVersion: 1,
  destination: mockDestination,
  startDate: '2026-09-01',
  endDate: '2026-09-01',
  peopleCount: 2,
  preferences: ['culture'],
  pace: 'normal',
  weather: mockWeatherList,
  accommodation: [
    {
      areaName: '春熙路/太古里商圈',
      anchorPoi: '春熙路地铁站',
      recommendedReason: '市中心交通便捷'
    }
  ],
  days: [
    {
      date: '2026-09-01',
      dayIndex: 1,
      weatherDate: '2026-09-01',
      summary: '探访三国历史与民俗古街',
      items: [
        {
          clientId: 'item-d1-1',
          type: 'attraction',
          poiId: 'POI_001',
          name: '武侯祠博物馆',
          startTime: '09:30',
          endTime: '12:00',
          description: '参观三国遗迹',
          recommendationReason: '深入了解三国历史',
          address: '成都市武侯区武侯祠大街231号',
          location: { latitude: 30.6425, longitude: 104.0489 },
          estimatedCostCny: 50,
          costBasis: 'model_estimate',
          businessHoursStatus: 'verified',
          tips: ['建议租用讲解器']
        },
        {
          clientId: 'item-d1-2',
          type: 'food',
          poiId: 'POI_002',
          name: '锦里古街',
          startTime: '12:30',
          endTime: '14:30',
          description: '品尝成都特色小吃',
          recommendationReason: '汇聚成都地道风味',
          address: '成都市武侯区武侯祠大街231号附1号',
          location: { latitude: 30.6438, longitude: 104.0498 },
          estimatedCostCny: 60,
          costBasis: 'model_estimate',
          businessHoursStatus: 'verified',
          tips: ['品尝三大炮']
        }
      ]
    }
  ],
  budget: {
    totalEstimatedCny: 220,
    currency: 'CNY',
    perPersonEstimatedCny: 110,
    categories: [
      { category: '门票与游玩', estimatedCostCny: 100 },
      { category: '餐饮美食', estimatedCostCny: 120 }
    ],
    notes: []
  },
  transportation: [],
  tips: ['成都气候适宜，出行舒适'],
  dataNotices: []
};

test('validateAiTripOutput: valid plan passes with zero errors', () => {
  const result = validateAiTripOutput(mockValidPlan, {
    destination: mockDestination,
    startDate: '2026-09-01',
    endDate: '2026-09-01',
    peopleCount: 2,
    pace: 'normal',
    allowedPois: [mockPoi1, mockPoi2]
  });

  assert.equal(result.isValid, true);
  assert.equal(result.errors.length, 0);
  assert.ok(result.plan);
});

test('validateAiTripOutput: intercepts non-object or invalid JSON schema root', () => {
  const resultNull = validateAiTripOutput(null);
  assert.equal(resultNull.isValid, false);
  assert.equal(resultNull.errors[0].code, 'SCHEMA_INVALID_ROOT');

  const resultInvalidSchema = validateAiTripOutput({
    schemaVersion: 1,
    destination: mockDestination,
    // missing required days, startDate, endDate, etc.
    unknownExtraField: 'bad'
  });
  assert.equal(resultInvalidSchema.isValid, false);
  assert.ok(resultInvalidSchema.errors.some((e) => e.code === 'SCHEMA_VALIDATION_ERROR'));
});

test('validateAiTripOutput: intercepts day count mismatch and day date misalignment', () => {
  const mismatchedPlan: TripPlan = {
    ...mockValidPlan,
    days: [
      {
        ...mockValidPlan.days[0],
        dayIndex: 2, // invalid dayIndex
        date: '2026-09-02' // invalid date for day 1
      },
      {
        date: '2026-09-03',
        dayIndex: 2,
        weatherDate: '2026-09-03',
        summary: '多余的第2天',
        items: []
      }
    ]
  };

  const result = validateAiTripOutput(mismatchedPlan, {
    startDate: '2026-09-01',
    endDate: '2026-09-01', // expected 1 day
    allowedPois: [mockPoi1, mockPoi2]
  });

  assert.equal(result.isValid, false);
  assert.ok(result.errors.some((e) => e.code === 'DAY_COUNT_MISMATCH'));
  assert.ok(result.errors.some((e) => e.code === 'INVALID_DAY_INDEX'));
  assert.ok(result.errors.some((e) => e.code === 'INVALID_DAY_DATE'));
});

test('validateAiTripOutput: intercepts unknown POI, duplicate POI, time overlap, and pace over-capacity', () => {
  const invalidPlan: TripPlan = {
    ...mockValidPlan,
    pace: 'relaxed',
    days: [
      {
        ...mockValidPlan.days[0],
        items: [
          {
            ...mockValidPlan.days[0].items[0],
            startTime: '09:00',
            endTime: '12:00',
            poiId: 'UNKNOWN_POI_999' // 1. Unknown POI
          },
          {
            ...mockValidPlan.days[0].items[1],
            type: 'attraction',
            startTime: '11:00', // 2. Time overlap with item 0 (11:00 < 12:00)
            endTime: '13:00',
            poiId: 'POI_002'
          },
          {
            clientId: 'item-d1-3',
            type: 'attraction',
            poiId: 'POI_002', // 3. Duplicate POI (POI_002 reused)
            name: '锦里古街二访',
            startTime: '13:30',
            endTime: '15:00',
            description: '重访',
            recommendationReason: '重复',
            costBasis: 'model_estimate',
            businessHoursStatus: 'verified',
            tips: []
          },
          {
            clientId: 'item-d1-4',
            type: 'attraction',
            poiId: 'POI_003', // 4. 4th attraction exceeds relaxed limit (max 3)
            name: '杜甫草堂',
            startTime: '15:30',
            endTime: '17:30',
            description: '草堂游览',
            recommendationReason: '文化',
            costBasis: 'model_estimate',
            businessHoursStatus: 'verified',
            tips: []
          }
        ]
      }
    ]
  };

  const result = validateAiTripOutput(invalidPlan, {
    startDate: '2026-09-01',
    endDate: '2026-09-01',
    pace: 'relaxed',
    allowedPois: [mockPoi1, mockPoi2, mockPoi3]
  });

  assert.equal(result.isValid, false);
  assert.ok(result.errors.some((e) => e.code === 'UNKNOWN_POI_REFERENCE'), 'Must detect unknown POI');
  assert.ok(result.errors.some((e) => e.code === 'TIME_OVERLAP'), 'Must detect time overlap');
  assert.ok(result.errors.some((e) => e.code === 'DUPLICATE_POI'), 'Must detect duplicate POI');
  assert.ok(result.errors.some((e) => e.code === 'OVER_CAPACITY'), 'Must detect over capacity');
});

test('buildTripRepairPrompt: formats structured error list, context, and draft plan', () => {
  const { systemPrompt, userPrompt, promptVersion } = buildTripRepairPrompt(
    {
      promptVersion: '2026-08-31.v1',
      destination: {
        name: mockDestination.name,
        adcode: mockDestination.adcode,
        cityCode: mockDestination.cityCode
      },
      tripWindow: {
        startDate: '2026-09-01',
        endDate: '2026-09-01',
        totalDays: 1,
        peopleCount: 2
      },
      constraints: {
        pace: 'normal',
        transportPreference: 'public_transit',
        preferences: ['culture'],
        avoidCategories: [],
        dietaryRestrictions: [],
        isElderlyOrChild: false,
        specialNotes: []
      },
      accommodation: [],
      dailyWeather: [],
      allowedPoiIds: ['POI_001', 'POI_002'],
      allowedCandidatePois: []
    },
    mockValidPlan,
    [
      {
        code: 'UNKNOWN_POI_REFERENCE',
        path: 'days[0].items[0].poiId',
        message: '引用的 POI [UNKNOWN_99] 不在白名单中',
        severity: 'error'
      }
    ]
  );

  assert.ok(systemPrompt.includes('AI Travel Plan Repair Assistant'));
  assert.ok(systemPrompt.includes('UNKNOWN_POI_REFERENCE'));
  assert.ok(userPrompt.includes('<factual_context>'));
  assert.ok(userPrompt.includes('<validation_errors>'));
  assert.ok(userPrompt.includes('<invalid_draft_plan>'));
  assert.ok(promptVersion.length > 0);
});

test('generateAndValidateTripPlan: Path 1 - Valid initial generation succeeds without repair', async () => {
  const stubProvider = new StubLLMProvider(async () => mockValidPlan);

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

  const result = await generateAndValidateTripPlan(stubProvider, {
    destination: mockDestination,
    startDate: '2026-09-01',
    endDate: '2026-09-01',
    peopleCount: 2,
    mergedConstraints,
    weatherList: mockWeatherList,
    candidatePois: [mockPoi1, mockPoi2]
  });

  assert.equal(result.repaired, false);
  assert.equal(result.attempts, 1);
  assert.equal(result.plan.destination.name, '成都市');
  assert.equal(result.unknownPoiIds.length, 0);
  assert.ok(result.usage.totalTokens > 0);
});

test('generateAndValidateTripPlan: Path 2 - Invalid initial generation triggers repair and succeeds', async () => {
  let callCount = 0;
  const invalidFirstPlan: TripPlan = {
    ...mockValidPlan,
    days: [
      {
        ...mockValidPlan.days[0],
        items: [
          {
            ...mockValidPlan.days[0].items[0],
            poiId: 'UNKNOWN_HALLUCINATED_POI' // Causes UNKNOWN_POI_REFERENCE
          },
          mockValidPlan.days[0].items[1]
        ]
      }
    ]
  };

  const repairedSecondPlan: TripPlan = mockValidPlan; // Clean valid plan

  const stubProvider = new StubLLMProvider(async (input) => {
    callCount++;
    if (callCount === 1) {
      assert.equal(input.operation, 'generate_trip');
      return invalidFirstPlan;
    } else {
      assert.equal(input.operation, 'repair_trip');
      assert.ok(input.userPrompt.includes('UNKNOWN_POI_REFERENCE'));
      return repairedSecondPlan;
    }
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

  const result = await generateAndValidateTripPlan(stubProvider, {
    destination: mockDestination,
    startDate: '2026-09-01',
    endDate: '2026-09-01',
    peopleCount: 2,
    mergedConstraints,
    weatherList: mockWeatherList,
    candidatePois: [mockPoi1, mockPoi2]
  });

  assert.equal(callCount, 2, 'Must have called LLM exactly twice (1 initial + 1 repair)');
  assert.equal(result.repaired, true);
  assert.equal(result.attempts, 2);
  assert.ok(result.repairErrors && result.repairErrors.length > 0);
  assert.equal(result.plan.days[0].items[0].poiId, 'POI_001');
  assert.equal(result.plan.days[0].items[0].name, '武侯祠博物馆');
});

test('generateAndValidateTripPlan: Path 3 - Repair also fails validation, throws AI_INVALID_OUTPUT after 1 repair', async () => {
  let callCount = 0;
  const persistentlyInvalidPlan: TripPlan = {
    ...mockValidPlan,
    days: [
      {
        ...mockValidPlan.days[0],
        items: [
          {
            ...mockValidPlan.days[0].items[0],
            poiId: 'STILL_UNKNOWN_POI'
          }
        ]
      }
    ]
  };

  const stubProvider = new StubLLMProvider(async () => {
    callCount++;
    return persistentlyInvalidPlan;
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

  await assert.rejects(
    async () => {
      await generateAndValidateTripPlan(stubProvider, {
        destination: mockDestination,
        startDate: '2026-09-01',
        endDate: '2026-09-01',
        peopleCount: 2,
        mergedConstraints,
        weatherList: mockWeatherList,
        candidatePois: [mockPoi1, mockPoi2]
      });
    },
    (err: unknown) => {
      assert.ok(err instanceof AppError);
      assert.equal(err.code, 'AI_INVALID_OUTPUT');
      assert.equal(err.statusCode, 502);
      assert.ok(err.message.includes('UNKNOWN_POI_REFERENCE'));
      return true;
    }
  );

  assert.equal(callCount, 2, 'Must stop after exactly 1 repair attempt, never loop indefinitely');
});
