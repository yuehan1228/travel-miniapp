import assert from 'node:assert/strict';
import test from 'node:test';
import type { Trip } from '../src/db/schema/trips.js';
import type { TripPlan } from '@travel-miniapp/schemas';
import { StubLLMProvider } from '../src/providers/llm/index.js';
import { StubMapProvider } from '../src/providers/map/map-provider.js';
import { StubRouteProvider } from '../src/providers/route/route-provider.js';
import { StubWeatherProvider } from '../src/providers/weather/weather-provider.js';
import { WeatherService } from '../src/modules/weather/weather.service.js';
import { JobRepository } from '../src/worker/job.repository.js';
import {
  runTripGenerationWorkflow,
  type TripGenerationWorkflowDependencies
} from '../src/worker/trip-generation.workflow.js';
import { GenerationWorker } from '../src/worker/worker.js';
import { isRetryableError } from '../src/worker/generation-stage.js';
import { AppError } from '../src/errors.js';

function createTestEnvironment() {
  const tripStore = new Map<string, any>();
  const jobStore = new Map<string, any>();
  const stageUpdates: { stage: string; progress: number }[] = [];

  const mockDb: any = {
    transaction: async (cb: (tx: any) => Promise<any>) => {
      return cb(mockDb);
    },
    execute: async () => {
      for (const job of jobStore.values()) {
        if (job.status === 'queued') {
          return { rows: [{ ...job }] };
        }
      }
      return { rows: [] };
    },
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => {
            return Array.from(tripStore.values());
          }
        })
      })
    }),
    insert: () => ({
      values: (val: any) => ({
        returning: async () => {
          const id = val.id ?? `job-${Date.now()}`;
          const record = { id, ...val, createdAt: new Date(), updatedAt: new Date() };
          jobStore.set(id, record);
          return [record];
        }
      })
    }),
    update: () => ({
      set: (val: any) => ({
        where: () => ({
          returning: async () => {
            return [{ id: 'updated', ...val }];
          }
        })
      })
    })
  };

  const jobRepo = new JobRepository(mockDb);
  jobRepo.updateProgress = async (jobId: string, stage: string, progress: number) => {
    stageUpdates.push({ stage, progress });
    const job = jobStore.get(jobId);
    if (job) {
      job.stage = stage;
      job.progress = Math.max(job.progress || 0, progress);
    }
  };

  jobRepo.completeJob = async (jobId: string, payload?: Record<string, unknown>) => {
    const job = jobStore.get(jobId);
    if (job) {
      job.status = 'succeeded';
      job.stage = 'succeeded';
      job.progress = 100;
      job.payload = payload;
    }
    const trip = Array.from(tripStore.values())[0];
    if (trip) {
      trip.status = 'ready';
    }
  };

  jobRepo.failJob = async (jobId: string, error: { code: string; message: string }) => {
    const job = jobStore.get(jobId);
    if (job) {
      job.status = 'failed';
      job.stage = 'failed';
      job.errorCode = error.code;
      job.errorMessage = error.message;
    }
    const trip = Array.from(tripStore.values())[0];
    if (trip) {
      trip.status = 'failed';
    }
  };

  const weatherProvider = new StubWeatherProvider();
  const weatherRepo: any = {
    findCache: async () => [],
    saveCache: async () => {},
    findClimateNormals: async () => null
  };
  const weatherService = new WeatherService(weatherProvider, weatherRepo);
  const mapProvider = new StubMapProvider();
  const routeProvider = new StubRouteProvider();

  return {
    mockDb,
    tripStore,
    jobStore,
    stageUpdates,
    jobRepo,
    weatherService,
    mapProvider,
    routeProvider
  };
}

test('runTripGenerationWorkflow: completes end-to-end flow with stubs to validated plan', async () => {
  const env = createTestEnvironment();

  const tripId = 'trip-chengdu-01';
  const trip: Trip = {
    id: tripId,
    userId: 'user-01',
    destinationName: '成都市',
    destinationAdcode: '510100',
    destinationCityCode: '028',
    destinationLatitude: 30.5728 as any,
    destinationLongitude: 104.0668 as any,
    startDate: '2026-09-01' as any,
    endDate: '2026-09-02' as any,
    peopleCount: 2,
    departureCity: '北京',
    budgetTotal: '3000.00' as any,
    preferences: ['culture', 'nature'] as any,
    pace: 'normal' as any,
    transportPreference: 'public_transit' as any,
    additionalRequirements: '想看大熊猫，不吃辣',
    status: 'draft' as any,
    currentVersion: 0,
    shareToken: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null
  };
  env.tripStore.set(tripId, trip);

  const jobId = 'job-01';
  env.jobStore.set(jobId, {
    id: jobId,
    tripId,
    status: 'running',
    stage: 'parsing_requirements',
    progress: 10,
    attempts: 1
  });

  const validPlan: TripPlan = {
    schemaVersion: 1,
    destination: {
      name: '成都市',
      adcode: '510100',
      cityCode: '028',
      location: { latitude: 30.5728, longitude: 104.0668 }
    },
    startDate: '2026-09-01',
    endDate: '2026-09-02',
    peopleCount: 2,
    preferences: ['culture', 'nature'],
    pace: 'normal',
    weather: [
      {
        date: '2026-09-01',
        weatherType: 'forecast',
        condition: '多云',
        tempMinC: 20,
        tempMaxC: 28,
        precipitationMm: 0,
        windScale: '2级',
        airQuality: '优',
        sourceName: 'qweather',
        sourceUpdatedAt: '2026-08-31T00:00:00Z',
        confidenceNote: null
      },
      {
        date: '2026-09-02',
        weatherType: 'forecast',
        condition: '晴',
        tempMinC: 21,
        tempMaxC: 29,
        precipitationMm: 0,
        windScale: '1级',
        airQuality: '优',
        sourceName: 'qweather',
        sourceUpdatedAt: '2026-08-31T00:00:00Z',
        confidenceNote: null
      }
    ],
    accommodation: [
      {
        areaName: '春熙路/太古里商圈',
        recommendedReason: '交通便利，餐饮丰富',
        budgetTier: 'comfort',
        location: { latitude: 30.6567, longitude: 104.0817 }
      }
    ],
    days: [
      {
        dayIndex: 1,
        date: '2026-09-01',
        weatherDate: '2026-09-01',
        summary: '古蜀文化与历史街区',
        items: [
          {
            clientId: 'item_1_1',
            type: 'attraction',
            poiId: 'stub_poi_001',
            name: '锦里古街',
            startTime: '09:30',
            endTime: '12:00',
            description: '漫步三国文化街区，体验老成都民俗风情。',
            recommendationReason: '经典历史街区',
            costBasis: 'provider',
            businessHoursStatus: 'verified',
            tips: ['建议早点前往避免拥挤']
          }
        ]
      },
      {
        dayIndex: 2,
        date: '2026-09-02',
        weatherDate: '2026-09-02',
        summary: '萌兰与大熊猫自然体验',
        items: [
          {
            clientId: 'item_2_1',
            type: 'attraction',
            poiId: 'stub_poi_002',
            name: '成都大熊猫繁育研究基地',
            startTime: '08:30',
            endTime: '12:00',
            description: '早晨前往熊猫基地，观赏可爱大熊猫进食与活动。',
            recommendationReason: '成都必游景点',
            costBasis: 'provider',
            businessHoursStatus: 'verified',
            tips: ['熊猫早晨最活跃']
          }
        ]
      }
    ],
    budget: {
      totalEstimatedCny: 1500,
      currency: 'CNY',
      perPersonEstimatedCny: 750,
      categories: [
        {
          category: 'attraction',
          estimatedCostCny: 200,
          description: '门票费用'
        }
      ]
    },
    transportation: [
      {
        type: 'metro',
        title: '成都市内地铁出行',
        description: '成都地铁网络覆盖主要景区，推荐使用天府通乘车。'
      }
    ],
    tips: ['注意防晒与随身携带雨具'],
    dataNotices: []
  };

  const llmProvider = new StubLLMProvider((input) => {
    if (input.operation === 'parse_requirements') {
      return {
        avoidCategories: [],
        dietaryRestrictions: ['不吃辣'],
        preferredInterests: ['nature'],
        specialNotes: ['大熊猫']
      };
    }
    return validPlan;
  });

  const dependencies: TripGenerationWorkflowDependencies = {
    db: env.mockDb,
    jobRepo: env.jobRepo,
    llmProvider,
    mapProvider: env.mapProvider,
    weatherService: env.weatherService,
    routeProvider: env.routeProvider
  };

  const result = await runTripGenerationWorkflow({ tripId, jobId }, dependencies);

  // 1. Result validation
  assert.ok(result.plan);
  assert.equal(result.plan.destination.name, '成都市');
  assert.equal(result.plan.days.length, 2);
  assert.equal(result.attempts, 1);
  assert.equal(result.repaired, false);

  // 2. Stages progressed in order with monotonically advancing progress
  const stages = env.stageUpdates.map((s) => s.stage);
  assert.ok(stages.includes('parsing_requirements'));
  assert.ok(stages.includes('fetching_weather'));
  assert.ok(stages.includes('searching_pois'));
  assert.ok(stages.includes('planning_routes'));
  assert.ok(stages.includes('generating_plan'));
  assert.ok(stages.includes('validating_saving'));

  for (let i = 0; i < env.stageUpdates.length - 1; i++) {
    assert.ok(env.stageUpdates[i + 1].progress >= env.stageUpdates[i].progress);
  }

  // 3. Job and Trip status completed
  const completedJob = env.jobStore.get(jobId);
  assert.equal(completedJob.status, 'succeeded');
  assert.equal(completedJob.stage, 'succeeded');
  assert.equal(completedJob.progress, 100);

  const updatedTrip = env.tripStore.get(tripId);
  assert.equal(updatedTrip.status, 'ready');
});

test('GenerationWorker: processes claimed jobs and fails safely with error preservation', async () => {
  const env = createTestEnvironment();

  const tripId = 'trip-error-01';
  env.tripStore.set(tripId, {
    id: tripId,
    destinationName: '成都市',
    startDate: '2026-09-01',
    endDate: '2026-09-01',
    peopleCount: 1,
    preferences: [],
    pace: 'normal',
    transportPreference: 'taxi',
    status: 'queued'
  });

  const jobId = 'job-error-01';
  env.jobStore.set(jobId, {
    id: jobId,
    tripId,
    status: 'queued',
    stage: 'queued',
    progress: 0,
    attempts: 0
  });

  // LLM throws an unrecoverable validation error
  const failingLLM = new StubLLMProvider(() => {
    throw new AppError('AI_INVALID_OUTPUT', 502, 'LLM produced invalid JSON schema after repair');
  });

  const worker = new GenerationWorker({
    db: env.mockDb,
    jobRepo: env.jobRepo,
    llmProvider: failingLLM,
    mapProvider: env.mapProvider,
    weatherService: env.weatherService,
    routeProvider: env.routeProvider
  });

  // 1. Process job and assert error is thrown
  await assert.rejects(async () => {
    await worker.processJob({
      id: jobId,
      tripId,
      status: 'running',
      stage: 'parsing_requirements',
      progress: 0,
      attempts: 1,
      jobType: 'generate',
      payload: {},
      availableAt: new Date(),
      lockedAt: new Date(),
      startedAt: new Date(),
      finishedAt: null,
      errorCode: null,
      errorMessage: null,
      createdAt: new Date(),
      updatedAt: new Date()
    } as any);
  });

  // 2. Verify error stage and code were preserved on job and trip
  const failedJob = env.jobStore.get(jobId);
  assert.equal(failedJob.status, 'failed');
  assert.equal(failedJob.stage, 'failed');
  assert.equal(failedJob.errorCode, 'AI_INVALID_OUTPUT');
  assert.ok(failedJob.errorMessage.includes('LLM produced invalid JSON schema'));

  const failedTrip = env.tripStore.get(tripId);
  assert.equal(failedTrip.status, 'failed');
});

test('GenerationWorker: runOnce claims next queued job and returns false when queue is empty', async () => {
  const env = createTestEnvironment();

  const tripId = 'trip-runonce-01';
  env.tripStore.set(tripId, {
    id: tripId,
    destinationName: '成都市',
    startDate: '2026-09-01',
    endDate: '2026-09-02',
    peopleCount: 2,
    preferences: [],
    pace: 'normal',
    transportPreference: 'taxi',
    status: 'queued'
  });

  const jobId = 'job-runonce-01';
  env.jobStore.set(jobId, {
    id: jobId,
    tripId,
    status: 'queued',
    stage: 'queued',
    progress: 0,
    attempts: 0
  });

  const validPlan: TripPlan = {
    schemaVersion: 1,
    destination: {
      name: '成都市',
      adcode: '510100',
      cityCode: '028',
      location: { latitude: 30.5728, longitude: 104.0668 }
    },
    startDate: '2026-09-01',
    endDate: '2026-09-02',
    peopleCount: 2,
    preferences: ['culture'],
    pace: 'normal',
    weather: [
      {
        date: '2026-09-01',
        weatherType: 'forecast',
        condition: '晴',
        tempMinC: 20,
        tempMaxC: 28,
        precipitationMm: 0,
        windScale: '2级',
        airQuality: '优',
        sourceName: 'qweather',
        sourceUpdatedAt: '2026-08-31T00:00:00Z',
        confidenceNote: null
      },
      {
        date: '2026-09-02',
        weatherType: 'forecast',
        condition: '晴',
        tempMinC: 20,
        tempMaxC: 28,
        precipitationMm: 0,
        windScale: '2级',
        airQuality: '优',
        sourceName: 'qweather',
        sourceUpdatedAt: '2026-08-31T00:00:00Z',
        confidenceNote: null
      }
    ],
    accommodation: [],
    days: [
      {
        dayIndex: 1,
        date: '2026-09-01',
        weatherDate: '2026-09-01',
        summary: '锦里古街游览',
        items: [
          {
            clientId: 'item_1_1',
            type: 'attraction',
            poiId: 'stub_poi_001',
            name: '锦里古街',
            startTime: '10:00',
            endTime: '12:00',
            description: '游览古街。',
            recommendationReason: '推荐游览',
            costBasis: 'provider',
            businessHoursStatus: 'verified',
            tips: []
          }
        ]
      },
      {
        dayIndex: 2,
        date: '2026-09-02',
        weatherDate: '2026-09-02',
        summary: '大熊猫繁育基地游览',
        items: [
          {
            clientId: 'item_2_1',
            type: 'attraction',
            poiId: 'stub_poi_002',
            name: '成都大熊猫繁育研究基地',
            startTime: '09:00',
            endTime: '12:00',
            description: '游览熊猫基地。',
            recommendationReason: '推荐游览',
            costBasis: 'provider',
            businessHoursStatus: 'verified',
            tips: []
          }
        ]
      }
    ],
    budget: {
      totalEstimatedCny: 1000,
      currency: 'CNY',
      categories: []
    },
    transportation: [],
    tips: [],
    dataNotices: []
  };

  const llmProvider = new StubLLMProvider(() => validPlan);

  // Mock claimNextJob
  env.jobRepo.claimNextJob = async () => {
    for (const job of env.jobStore.values()) {
      if (job.status === 'queued') {
        job.status = 'running';
        job.attempts = (job.attempts || 0) + 1;
        return job;
      }
    }
    return null;
  };

  const worker = new GenerationWorker({
    db: env.mockDb,
    jobRepo: env.jobRepo,
    llmProvider,
    mapProvider: env.mapProvider,
    weatherService: env.weatherService,
    routeProvider: env.routeProvider
  });

  // First run: claims and executes job
  const ran = await worker.runOnce();
  assert.equal(ran, true);
  assert.equal(env.jobStore.get(jobId).status, 'succeeded');

  // Second run: queue is now empty
  const ranEmpty = await worker.runOnce();
  assert.equal(ranEmpty, false);
});

test('isRetryableError: classifies transient provider errors and permanent business errors', () => {
  // Retryable
  assert.equal(isRetryableError(new AppError('PROVIDER_QUOTA_EXCEEDED', 429, 'Rate limited')), true);
  assert.equal(isRetryableError(new AppError('WEATHER_UNAVAILABLE', 503, 'Weather upstream down')), true);
  assert.equal(isRetryableError(new AppError('AI_UNAVAILABLE', 503, 'AI upstream down')), true);
  assert.equal(isRetryableError(new AppError('AI_TIMEOUT', 503, 'AI request timed out')), true);
  assert.equal(isRetryableError({ statusCode: 503, message: 'Service Unavailable' }), true);
  assert.equal(isRetryableError({ name: 'TimeoutError', message: 'Connection timed out' }), true);

  // Non-retryable
  assert.equal(isRetryableError(new AppError('VALIDATION_ERROR', 400, 'Invalid parameters')), false);
  assert.equal(isRetryableError(new AppError('TRIP_NOT_FOUND', 404, 'Trip not found')), false);
  assert.equal(isRetryableError(new AppError('AI_INVALID_OUTPUT', 502, 'Validation failed')), false);
  assert.equal(isRetryableError(null), false);
});

