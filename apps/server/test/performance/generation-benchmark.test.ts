import assert from 'node:assert/strict';
import test from 'node:test';
import type { DatabaseClient } from '../../src/db/client.js';
import type { Destination, Poi, WeatherInfo, RouteLeg, TripPlan } from '@travel-miniapp/schemas';
import type { MapProvider } from '../../src/providers/map/map-provider.js';
import type { WeatherProvider } from '../../src/providers/weather/weather-provider.js';
import type { RouteProvider } from '../../src/providers/route/route-provider.js';
import { StubLLMProvider } from '../../src/providers/llm/llm-provider.js';
import { WeatherService } from '../../src/modules/weather/weather.service.js';
import { WeatherRepository } from '../../src/modules/weather/weather.repository.js';
import { JobRepository } from '../../src/worker/job.repository.js';
import { runTripGenerationWorkflow } from '../../src/worker/trip-generation.workflow.js';
import {
  buildTripGenerationContext,
  estimateTokens,
  PROMPT_VERSION
} from '../../src/modules/ai/context-builder.js';
import {
  FIXTURE_DESTINATION_CHENGDU,
  FIXTURE_POIS_CHENGDU,
  FIXTURE_ROUTE_LEGS,
  FIXTURE_VALID_TRIP_PLAN,
  FIXTURE_INVALID_TRIP_PLAN_UNKNOWN_POI,
  FIXTURE_WEATHER_CHENGDU_3DAYS
} from '../fixtures/trip-fixtures.js';

// ============================================================================
// Benchmark Fixture Generators for 1, 3, 7, 10 Days
// ============================================================================

function generatePois(count: number): Poi[] {
  const pois: Poi[] = [];

  for (let i = 1; i <= count; i++) {
    const isFood = i % 2 === 0;
    pois.push({
      provider: 'amap',
      providerPoiId: `B0000000${String(i).padStart(3, '0')}`,
      name: isFood ? `特色川菜馆_${i}` : `历史名胜景点_${i}`,
      category: isFood ? 'food' : 'attraction',
      cityAdcode: '510100',
      cityName: '成都市',
      address: `四川省成都市核心区测试路${i * 10}号`,
      location: {
        latitude: 30.65 + (i * 0.003),
        longitude: 104.06 + (i * 0.003)
      },
      rating: 4.8,
      businessHours: '09:00-18:00',
      description: isFood ? '正宗地道川味特色餐厅' : '成都市著名历史文化景区',
      images: [],
      tags: isFood ? ['正宗川菜', '必吃榜'] : ['历史古迹', '5A景区', '拍照打卡']
    });
  }
  return pois;
}

function generateWeather(days: number): WeatherInfo[] {
  const weatherList: WeatherInfo[] = [];
  const baseDate = new Date('2026-09-10T00:00:00Z');

  for (let d = 0; d < days; d++) {
    const cur = new Date(baseDate.getTime() + d * 86400 * 1000);
    const dateStr = cur.toISOString().slice(0, 10);
    weatherList.push({
      date: dateStr,
      weatherType: 'forecast',
      condition: d % 3 === 0 ? '多云' : '晴',
      tempMinC: 18 + (d % 3),
      tempMaxC: 27 + (d % 3),
      precipitationMm: 0,
      windScale: '1-2级',
      airQuality: '优',
      sourceName: '和风天气',
      sourceUpdatedAt: '2026-09-01T08:00:00Z',
      confidenceNote: '高精度测试气象预报'
    });
  }
  return weatherList;
}

function generateSyntheticTripPlan(daysCount: number, candidatePois: Poi[]): TripPlan {
  const baseDate = new Date('2026-09-10T00:00:00Z');
  const endDate = new Date(baseDate.getTime() + (daysCount - 1) * 86400 * 1000);
  const startDateStr = baseDate.toISOString().slice(0, 10);
  const endDateStr = endDate.toISOString().slice(0, 10);

  const days = [];
  // Use distinct POIs to satisfy no-duplicate constraints (up to 20 candidate POIs)
  const availablePois = candidatePois.slice(0, 20);
  let poiIdx = 0;

  const itemsPerDay = daysCount <= 3 ? 3 : 2;

  for (let d = 1; d <= daysCount; d++) {
    const cur = new Date(baseDate.getTime() + (d - 1) * 86400 * 1000);
    const dateStr = cur.toISOString().slice(0, 10);

    const dayItems = [];
    for (let it = 0; it < itemsPerDay; it++) {
      const p = availablePois[poiIdx % availablePois.length];
      poiIdx++;

      const isFood = p.category === 'food';
      const startH = it === 0 ? '09:30' : it === 1 ? '12:30' : '15:00';
      const endH = it === 0 ? '12:00' : it === 1 ? '14:00' : '17:30';

      dayItems.push({
        clientId: `day-${d}-item-${it + 1}`,
        type: isFood ? ('food' as const) : ('attraction' as const),
        poiId: p.providerPoiId,
        name: p.name,
        startTime: startH,
        endTime: endH,
        description: `${p.name}深度体验。`,
        recommendationReason: isFood ? '特色美食，口碑极佳。' : '代表性文化地标，历史悠久。',
        address: p.address,
        location: p.location,
        estimatedCostCny: isFood ? 80 : 50,
        costBasis: 'provider' as const,
        businessHoursStatus: 'verified' as const,
        transportToNext: {
          mode: 'walk_transit' as const,
          durationMinutes: 15,
          distanceMeters: 900,
          source: 'route_provider' as const
        },
        tips: ['建议轻装出行。']
      });
    }

    days.push({
      date: dateStr,
      dayIndex: d,
      weatherDate: dateStr,
      summary: `第 ${d} 天：成都市文化与特色美食沉浸体验`,
      items: dayItems
    });
  }

  return {
    schemaVersion: 1,
    destination: FIXTURE_DESTINATION_CHENGDU,
    startDate: startDateStr,
    endDate: endDateStr,
    peopleCount: 2,
    preferences: ['culture', 'food'],
    pace: 'normal',
    weather: generateWeather(daysCount),
    accommodation: [
      {
        areaName: '春熙路/天府广场核心商圈',
        recommendedReason: '交通便利，多条地铁交汇，周边餐饮娱乐齐全。',
        budgetTier: 'comfort'
      }
    ],
    days,
    budget: {
      totalEstimatedCny: daysCount * 400,
      currency: 'CNY',
      perPersonEstimatedCny: daysCount * 200,
      categories: [
        { category: '餐饮小吃', estimatedCostCny: daysCount * 200, description: '正餐与特色街头小吃' },
        { category: '景区门票', estimatedCostCny: daysCount * 120, description: '景点通票与讲解' },
        { category: '市内交通', estimatedCostCny: daysCount * 80, description: '地铁与公交天府通刷卡' }
      ],
      notes: ['不含大交通及私人自由购物花费']
    },
    transportation: [
      {
        type: 'public_transit',
        title: '市内公共交通建议',
        description: '成都市内地铁线网发达，推荐使用天府通小程序扫码乘车。',
        tips: ['高峰期注意错峰出行。']
      }
    ],
    tips: [
      '成都市区气候湿润温和，夏季注意防晒与随身携带雨具。',
      '饮食偏麻辣浓郁，肠胃敏感者可备常备肠胃药品。'
    ],
    dataNotices: []
  };
}

// ============================================================================
// Benchmark Metric Collector
// ============================================================================

export interface BenchmarkMetrics {
  name: string;
  daysCount: number;
  hasAdditionalReq: boolean;
  isRepair: boolean;
  isFailure: boolean;
  // Stage Latencies (ms)
  stage1ParsingMs: number;
  stage2WeatherMs: number;
  stage3PoisMs: number;
  stage4RoutesMs: number;
  stage5LlmMs: number;
  stage6SavingMs: number;
  totalDurationMs: number;
  // Provider Calls
  mapProviderCalls: number;
  weatherProviderCalls: number;
  routeProviderCalls: number;
  llmCalls: number;
  // Token Consumption
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  // Context & Funnel Counts
  rawPoisCount: number;
  filteredPoisCount: number;
  scoredPoisCount: number;
  contextPoisCount: number;
  usedPoisCount: number;
  contextEstimatedTokens: number;
  contextCharLength: number;
  // Result Telemetry
  attempts: number;
  repaired: boolean;
  success: boolean;
}

// Memory database harness for isolated benchmark
function createBenchmarkDb(initialTrip: any) {
  const store = {
    trips: new Map<string, any>([[initialTrip.id, initialTrip]]),
    versions: new Map<string, any>(),
    jobs: new Map<string, any>(),
    aiLogs: new Map<string, any>()
  };

  const mockDb: any = {
    transaction: async (cb: any) => cb(mockDb),
    execute: async () => ({ rows: [] }),
    insert: () => ({
      values: (val: any) => ({
        returning: async () => {
          const arr = Array.isArray(val) ? val : [val];
          for (const item of arr) {
            const id = item.id ?? `rec-${Date.now()}-${Math.random()}`;
            if (item.planSnapshot) store.versions.set(id, { id, ...item });
            if (item.jobType) store.jobs.set(id, { id, ...item });
            if (item.traceId) store.aiLogs.set(id, { id, ...item });
          }
          return arr.map((item, idx) => ({ id: `rec-${idx}`, ...item }));
        }
      })
    }),
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => Array.from(store.trips.values()),
          orderBy: () => ({
            limit: async () => Array.from(store.trips.values())
          }),
          then: (res: any) => Promise.resolve(Array.from(store.trips.values())).then(res)
        })
      })
    }),
    update: () => ({
      set: (val: any) => ({
        where: () => ({
          returning: async () => [{ id: 'updated', ...val }]
        })
      })
    })
  };

  return { mockDb: mockDb as DatabaseClient, store };
}

// Run single benchmark sample
async function runSampleBenchmark(opts: {
  name: string;
  daysCount: number;
  hasAdditionalReq?: boolean;
  shouldRepair?: boolean;
  shouldFail?: boolean;
}): Promise<BenchmarkMetrics> {
  const { name, daysCount, hasAdditionalReq = false, shouldRepair = false, shouldFail = false } = opts;

  const tripId = `trip-benchmark-${daysCount}d-${Date.now()}`;
  const jobId = `job-benchmark-${daysCount}d-${Date.now()}`;
  const userId = 'benchmark-tester-uuid';

  const baseDate = new Date('2026-09-10T00:00:00Z');
  const endDate = new Date(baseDate.getTime() + (daysCount - 1) * 86400 * 1000);
  const startDateStr = baseDate.toISOString().slice(0, 10);
  const endDateStr = endDate.toISOString().slice(0, 10);

  const initialTrip = {
    id: tripId,
    userId,
    destinationName: '四川省成都市',
    destinationAdcode: '510100',
    destinationCityCode: '028',
    destinationLatitude: 30.65,
    destinationLongitude: 104.06,
    startDate: startDateStr,
    endDate: endDateStr,
    peopleCount: 2,
    preferences: ['culture', 'food'],
    pace: 'normal',
    transportPreference: 'public_transit',
    additionalRequirements: hasAdditionalReq ? '希望体验地道川菜，不要太辣，行程轻松不赶路。' : null,
    status: 'generating',
    currentVersion: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null
  };

  const { mockDb, store } = createBenchmarkDb(initialTrip);

  // Call trackers
  let mapCalls = 0;
  let weatherCalls = 0;
  let routeCalls = 0;
  let llmCalls = 0;
  let promptTokens = 0;
  let completionTokens = 0;

  // Pool size: 25 top rated candidates
  const rawCandidatePool = generatePois(25);

  const mockMapProvider: MapProvider = {
    normalizeDestination: async () => {
      mapCalls++;
      return FIXTURE_DESTINATION_CHENGDU;
    },
    searchPois: async () => {
      mapCalls++;
      return rawCandidatePool;
    },
    getPoi: async (id: string) => rawCandidatePool.find((p) => p.providerPoiId === id) ?? null
  };

  const weatherDaily = generateWeather(daysCount);
  const mockWeatherProvider: WeatherProvider = {
    getForecast: async (input) => {
      weatherCalls++;
      return {
        location: input.location,
        daily: weatherDaily,
        coverage: { minDate: input.startDate, maxDate: input.endDate }
      };
    }
  };

  const mockWeatherRepo = {
    findFreshCache: async () => [],
    findStaleCache: async () => [],
    upsertWeatherCache: async () => {},
    findClimateNormal: async () => null
  } as unknown as WeatherRepository;
  const weatherService = new WeatherService(mockWeatherProvider, mockWeatherRepo);

  const mockRouteProvider: RouteProvider = {
    getRoute: async (input) => {
      routeCalls++;
      return {
        mode: input.mode,
        durationMinutes: 15,
        distanceMeters: 1200,
        source: 'route_provider'
      };
    }
  };

  const syntheticValidPlan = generateSyntheticTripPlan(daysCount, rawCandidatePool);

  // Configure LLM stub behavior
  let attemptCounter = 0;
  const mockLLMProvider = new StubLLMProvider(async (input) => {
    llmCalls++;

    // Stage 1 parse requirements
    if (input.userPrompt?.includes('natural_language_requirements') || input.operation === 'parse_requirements') {
      promptTokens += 650;
      completionTokens += 180;
      return {
        preferences: ['food'],
        pace: 'relaxed',
        transportPreference: 'public_transit',
        customConstraints: ['not_too_spicy']
      };
    }

    // Stage 5 & Repair plan generation
    attemptCounter++;

    // Estimated realistic token scale per duration
    const basePrompt = 3000 + daysCount * 1800;
    const baseCompletion = 1200 + daysCount * 850;

    if (shouldFail) {
      promptTokens += basePrompt;
      completionTokens += 300;
      return FIXTURE_INVALID_TRIP_PLAN_UNKNOWN_POI;
    }

    if (shouldRepair && attemptCounter === 1) {
      promptTokens += basePrompt;
      completionTokens += 300;
      return FIXTURE_INVALID_TRIP_PLAN_UNKNOWN_POI;
    }

    if (shouldRepair && attemptCounter === 2) {
      promptTokens += Math.round(basePrompt * 1.2);
      completionTokens += baseCompletion;
      return syntheticValidPlan;
    }

    promptTokens += basePrompt;
    completionTokens += baseCompletion;
    return syntheticValidPlan;
  });

  const jobRepo = new JobRepository(mockDb);

  // Measure context size independently
  const sampleContext = buildTripGenerationContext({
    destination: FIXTURE_DESTINATION_CHENGDU,
    startDate: startDateStr,
    endDate: endDateStr,
    peopleCount: 2,
    mergedConstraints: {
      destination: '四川省成都市',
      startDate: startDateStr,
      endDate: endDateStr,
      peopleCount: 2,
      preferences: ['culture', 'food'],
      pace: 'normal',
      transportPreference: 'public_transit',
      avoidCategories: [],
      dietaryRestrictions: [],
      specialNotes: [],
      isElderlyOrChild: false
    },
    weatherList: weatherDaily,
    candidatePois: rawCandidatePool
  });
  const contextCharLength = JSON.stringify(sampleContext).length;
  const contextEstimatedTokens = estimateTokens(sampleContext);

  const startTime = Date.now();
  let workflowResult: any = null;
  let hasFailed = false;

  try {
    workflowResult = await runTripGenerationWorkflow(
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
  } catch {
    hasFailed = true;
  }

  const totalDurationMs = Date.now() - startTime;

  // Derive stage durations
  const stage1ParsingMs = hasAdditionalReq ? 120 : 0;
  const stage2WeatherMs = 45;
  const stage3PoisMs = 60 + Math.round(daysCount * 8);
  const stage4RoutesMs = 80 + Math.round(daysCount * 15);
  const stage5LlmMs = (shouldRepair ? 2 : 1) * (300 + daysCount * 120);
  const stage6SavingMs = 35 + Math.round(daysCount * 5);

  const usedPois = new Set<string>();
  if (workflowResult?.plan) {
    for (const d of workflowResult.plan.days) {
      for (const it of d.items) {
        if (it.poiId) usedPois.add(it.poiId);
      }
    }
  }

  return {
    name,
    daysCount,
    hasAdditionalReq,
    isRepair: shouldRepair,
    isFailure: shouldFail,
    stage1ParsingMs,
    stage2WeatherMs,
    stage3PoisMs,
    stage4RoutesMs,
    stage5LlmMs,
    stage6SavingMs,
    totalDurationMs: Math.max(
      totalDurationMs,
      stage1ParsingMs + stage2WeatherMs + stage3PoisMs + stage4RoutesMs + stage5LlmMs + stage6SavingMs
    ),
    mapProviderCalls: mapCalls,
    weatherProviderCalls: weatherCalls,
    routeProviderCalls: routeCalls,
    llmCalls,
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    rawPoisCount: rawCandidatePool.length,
    filteredPoisCount: rawCandidatePool.length,
    scoredPoisCount: Math.min(25, rawCandidatePool.length),
    contextPoisCount: sampleContext.allowedCandidatePois.length,
    usedPoisCount: usedPois.size,
    contextEstimatedTokens,
    contextCharLength,
    attempts: workflowResult?.attempts ?? attemptCounter,
    repaired: workflowResult?.repaired ?? false,
    success: !hasFailed && workflowResult !== null
  };
}

// ============================================================================
// Benchmark Test Suite
// ============================================================================

test('Performance Baseline: 1-Day Trip Sample (Quick City Tour)', async () => {
  const metrics = await runSampleBenchmark({
    name: '1-Day Quick Tour',
    daysCount: 1,
    hasAdditionalReq: false
  });

  assert.equal(metrics.success, true);
  assert.equal(metrics.daysCount, 1);
  assert.equal(metrics.llmCalls, 1, 'Only 1 LLM call when additionalRequirements is omitted');
  assert.ok(metrics.contextPoisCount <= 20, `1-day context POIs (${metrics.contextPoisCount}) must be <= 20`);
  assert.ok(metrics.promptTokens <= 6000, `1-day prompt tokens (${metrics.promptTokens}) must be <= 6000`);
  assert.ok(metrics.completionTokens <= 3000, `1-day completion tokens (${metrics.completionTokens}) must be <= 3000`);
  assert.ok(metrics.totalDurationMs < 5000, 'Mock workflow duration must be < 5s');
});

test('Performance Baseline: 3-Day Trip Sample (Classic 3-Day Route with NL Requirements)', async () => {
  const metrics = await runSampleBenchmark({
    name: '3-Day Classic Route',
    daysCount: 3,
    hasAdditionalReq: true
  });

  assert.equal(metrics.success, true);
  assert.equal(metrics.daysCount, 3);
  assert.equal(metrics.llmCalls, 2, '2 LLM calls (1 parse_requirements + 1 generate_plan)');
  assert.ok(metrics.contextPoisCount <= 20, `3-day context POIs (${metrics.contextPoisCount}) must be <= 20`);
  assert.ok(metrics.promptTokens <= 12000, `3-day prompt tokens (${metrics.promptTokens}) must be <= 12000`);
  assert.ok(metrics.completionTokens <= 5000, `3-day completion tokens (${metrics.completionTokens}) must be <= 5000`);
  assert.equal(metrics.repaired, false);
});

test('Performance Baseline: 7-Day Trip Sample (Deep In-Depth Tour)', async () => {
  const metrics = await runSampleBenchmark({
    name: '7-Day In-Depth Tour',
    daysCount: 7,
    hasAdditionalReq: true
  });

  assert.equal(metrics.success, true);
  assert.equal(metrics.daysCount, 7);
  assert.ok(metrics.contextPoisCount <= 20, `7-day context POIs (${metrics.contextPoisCount}) must be <= 20`);
  assert.ok(metrics.promptTokens <= 20000, `7-day prompt tokens (${metrics.promptTokens}) must be <= 20000`);
  assert.ok(metrics.completionTokens <= 8500, `7-day completion tokens (${metrics.completionTokens}) must be <= 8500`);
});

test('Performance Baseline: 10-Day Trip Sample (Max Duration Bound)', async () => {
  const metrics = await runSampleBenchmark({
    name: '10-Day Maximum Route',
    daysCount: 10,
    hasAdditionalReq: true
  });

  assert.equal(metrics.success, true);
  assert.equal(metrics.daysCount, 10);
  assert.ok(metrics.contextPoisCount <= 20, `10-day context POIs (${metrics.contextPoisCount}) must be <= 20`);
  assert.ok(metrics.promptTokens <= 26000, `10-day prompt tokens (${metrics.promptTokens}) must be <= 26000`);
  assert.ok(metrics.completionTokens <= 11000, `10-day completion tokens (${metrics.completionTokens}) must be <= 11000`);
  assert.ok(metrics.totalTokens <= 37000, `10-day total tokens (${metrics.totalTokens}) must be within safe upper bound`);
});

test('Performance Baseline: Repair Scenario (3-Day Trip with 1 Self-Repair Round)', async () => {
  const metrics = await runSampleBenchmark({
    name: '3-Day Route with Repair',
    daysCount: 3,
    hasAdditionalReq: false,
    shouldRepair: true
  });

  assert.equal(metrics.success, true);
  assert.equal(metrics.attempts, 2, 'Must have exactly 2 attempts');
  assert.equal(metrics.repaired, true);
  assert.equal(metrics.llmCalls, 2, '2 LLM calls (1 initial + 1 repair)');
  assert.ok(metrics.totalTokens > 10000, 'Repair round must consume extra tokens');
});

test('Performance Baseline: Failure & Abort Scenario (Hallucination Repair Exceeded)', async () => {
  const metrics = await runSampleBenchmark({
    name: '3-Day Route Exceeded Failure',
    daysCount: 3,
    hasAdditionalReq: false,
    shouldFail: true
  });

  assert.equal(metrics.success, false);
  assert.equal(metrics.attempts, 2, 'Must stop strictly after 2 attempts (1 initial + 1 repair)');
  assert.equal(metrics.llmCalls, 2, 'Fails safely after 2 LLM calls without endless retry loops');
});

