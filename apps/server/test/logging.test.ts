import assert from 'node:assert/strict';
import test from 'node:test';
import type { TripPlan } from '@travel-miniapp/schemas';
import { buildApp } from '../src/app.js';
import {
  generateTraceId,
  hashPayload,
  maskSensitiveData
} from '../src/logging/logger.js';
import { AiLogRepository } from '../src/logging/ai-log.repository.js';
import { runTripGenerationWorkflow } from '../src/worker/trip-generation.workflow.js';
import { StubWeatherProvider } from '../src/providers/weather/weather-provider.js';
import { StubMapProvider } from '../src/providers/map/map-provider.js';
import { WeatherService } from '../src/modules/weather/weather.service.js';
import { StubLLMProvider } from '../src/providers/llm/index.js';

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
  preferences: ['food'],
  pace: 'normal',
  weather: [],
  accommodation: [],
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

function createMockDb() {
  const logStore = new Map<string, any>();
  const tripStore = new Map<string, any>();
  const jobStore = new Map<string, any>();
  let logIdCounter = 1;

  const mockDb: any = {
    transaction: async (cb: any) => cb(mockDb),
    insert: (table: any) => ({
      values: (val: any) => ({
        returning: async () => {
          if (val.traceId !== undefined) {
            const id = val.id ?? `log-${logIdCounter++}`;
            const record = {
              id,
              ...val,
              createdAt: val.createdAt ?? new Date()
            };
            logStore.set(id, record);
            return [record];
          }
          if (val.destinationName !== undefined) {
            const id = val.id ?? `trip-1`;
            const record = {
              id,
              ...val,
              status: val.status ?? 'draft',
              currentVersion: 0,
              createdAt: new Date(),
              updatedAt: new Date(),
              deletedAt: null
            };
            tripStore.set(id, record);
            return [record];
          }
          const id = val.id ?? `rec-${logIdCounter++}`;
          return [{ id, ...val, createdAt: new Date() }];
        }
      })
    }),
    select: () => ({
      from: (table: any) => ({
        where: (condition: any) => {
          return {
            orderBy: () => ({
              limit: async (lim: number) => Array.from(logStore.values()).slice(0, lim)
            }),
            limit: async (lim: number) => Array.from(tripStore.values()).slice(0, lim)
          };
        }
      })
    }),
    update: () => ({
      set: () => ({
        where: () => ({
          returning: async () => []
        })
      })
    })
  };

  return { mockDb, logStore, tripStore, jobStore };
}

test('logging: maskSensitiveData redacts tokens, openids, codes, prompts, and api keys', () => {
  const sensitivePayload = {
    destination: '成都市',
    peopleCount: 2,
    code: 'wx-code-123456',
    token: 'jwt.token.secret',
    openid: 'wx-openid-abcdef',
    apiKey: 'qweather-key-999',
    wechatAppSecret: 'app-secret-xyz',
    password: 'my-strong-password',
    authorization: 'Bearer eyJhbGciOi...',
    cookie: 'session=12345',
    shareToken: 'private-share-token',
    requestUrl: '/api/v1/trips/trip-1?shareToken=private-share-token&view=detail',
    prompt: 'You are an AI assistant...',
    additionalRequirements: '不要吃辣，带老人出行',
    nested: {
      api_key: 'nested-key',
      userPrompt: 'Generate a travel plan',
      allowedPublicInfo: '公开信息'
    },
    list: [
      { token: 'item-token', name: 'Item 1' }
    ]
  };

  const sanitized = maskSensitiveData(sensitivePayload) as any;

  // Sensitive keys must be redacted
  assert.equal(sanitized.code, '[REDACTED]');
  assert.equal(sanitized.token, '[REDACTED]');
  assert.equal(sanitized.openid, '[REDACTED]');
  assert.equal(sanitized.apiKey, '[REDACTED]');
  assert.equal(sanitized.wechatAppSecret, '[REDACTED]');
  assert.equal(sanitized.password, '[REDACTED]');
  assert.equal(sanitized.authorization, '[REDACTED]');
  assert.equal(sanitized.cookie, '[REDACTED]');
  assert.equal(sanitized.shareToken, '[REDACTED]');
  assert.equal(sanitized.requestUrl.includes('private-share-token'), false);
  assert.equal(sanitized.requestUrl.includes('view=detail'), true);
  assert.equal(sanitized.prompt, '[REDACTED]');
  assert.equal(sanitized.additionalRequirements, '[REDACTED]');
  assert.equal(sanitized.nested.api_key, '[REDACTED]');
  assert.equal(sanitized.nested.userPrompt, '[REDACTED]');
  assert.equal(sanitized.list[0].token, '[REDACTED]');

  // Non-sensitive fields must remain intact
  assert.equal(sanitized.destination, '成都市');
  assert.equal(sanitized.peopleCount, 2);
  assert.equal(sanitized.nested.allowedPublicInfo, '公开信息');
  assert.equal(sanitized.list[0].name, 'Item 1');
});

test('logging: hashPayload produces deterministic 64-char hex SHA-256 hash', () => {
  const inputA = { query: '成都市', count: 2 };
  const inputB = { query: '成都市', count: 2 };
  const inputC = { query: '北京市', count: 2 };

  const hashA = hashPayload(inputA);
  const hashB = hashPayload(inputB);
  const hashC = hashPayload(inputC);

  assert.equal(typeof hashA, 'string');
  assert.equal(hashA.length, 64);
  assert.equal(hashA, hashB);
  assert.notEqual(hashA, hashC);
});

test('logging: generateTraceId creates valid uuid string', () => {
  const traceId1 = generateTraceId();
  const traceId2 = generateTraceId();

  assert.equal(typeof traceId1, 'string');
  assert.equal(traceId1.length, 36);
  assert.notEqual(traceId1, traceId2);
});

test('logging: AiLogRepository records and auto-masks contextSummary', async () => {
  const { mockDb, logStore } = createMockDb();
  const repo = new AiLogRepository(mockDb);

  const log = await repo.recordAiLog({
    traceId: 'trace-123',
    tripId: 'trip-456',
    jobId: 'job-789',
    operation: 'generate_trip_plan',
    provider: 'deepseek',
    model: 'deepseek-chat',
    promptVersion: 'generate-trip-v1',
    inputTokens: 1200,
    outputTokens: 800,
    latencyMs: 345,
    status: 'succeeded',
    contextSummary: {
      destination: '成都市',
      token: 'should-be-masked-token',
      prompt: 'should-be-masked-prompt'
    }
  });

  assert.ok(log.id);
  assert.equal(log.traceId, 'trace-123');
  assert.equal(log.tripId, 'trip-456');
  assert.equal(log.jobId, 'job-789');
  assert.equal(log.operation, 'generate_trip_plan');
  assert.equal(log.inputTokens, 1200);
  assert.equal(log.outputTokens, 800);
  assert.equal(log.latencyMs, 345);
  assert.equal(log.status, 'succeeded');

  // Verify contextSummary was automatically masked
  const stored = logStore.get(log.id);
  assert.equal(stored.contextSummary.destination, '成都市');
  assert.equal(stored.contextSummary.token, '[REDACTED]');
  assert.equal(stored.contextSummary.prompt, '[REDACTED]');
});

test('logging: AI workflow records traceId and logs on both success and failure paths', async () => {
  const { mockDb, logStore, tripStore } = createMockDb();
  const aiLogRepo = new AiLogRepository(mockDb);

  tripStore.set('trip-test-1', {
    id: 'trip-test-1',
    userId: 'user-1',
    destinationName: '成都市',
    startDate: '2026-09-01',
    endDate: '2026-09-02',
    peopleCount: 2,
    budgetTotal: '2000',
    preferences: ['food'],
    pace: 'normal',
    transportPreference: 'public_transit',
    additionalRequirements: '不要吃辣',
    currentVersion: 0
  });

  const stubLLM = new StubLLMProvider((input) => {
    if (input.operation === 'parse_requirements') {
      return {
        avoidCategories: ['spicy'],
        dietaryRestrictions: ['no_spicy'],
        preferredInterests: [],
        specialNotes: ['不要吃辣']
      };
    }
    return validPlan;
  });

  const weatherProvider = new StubWeatherProvider();
  const weatherRepo = {
    findFreshCache: async () => [],
    upsertWeatherCache: async () => {},
    findClimateNormal: async () => null
  } as any;
  const weatherService = new WeatherService(weatherProvider, weatherRepo);
  const mapProvider = new StubMapProvider();

  // 1. Success Path
  const result = await runTripGenerationWorkflow(
    { tripId: 'trip-test-1', jobId: 'job-1' },
    {
      db: mockDb,
      aiLogRepo,
      llmProvider: stubLLM,
      weatherService,
      mapProvider
    }
  );

  assert.ok(result.traceId);
  assert.equal(result.repaired, false);

  const logs = Array.from(logStore.values());
  assert.ok(logs.length >= 2); // parse_requirements & generate_trip_plan
  const genLog = logs.find((l) => l.operation === 'generate_trip_plan');
  assert.ok(genLog);
  assert.equal(genLog.traceId, result.traceId);
  assert.equal(genLog.tripId, 'trip-test-1');
  assert.equal(genLog.jobId, 'job-1');
  assert.equal(genLog.status, 'succeeded');

  // 2. Failure Path records failed status with traceId
  const failingLLM = new StubLLMProvider(() => {
    throw new Error('LLM connection timeout');
  });

  await assert.rejects(
    () =>
      runTripGenerationWorkflow(
        { tripId: 'trip-test-1', jobId: 'job-fail-1' },
        {
          db: mockDb,
          aiLogRepo,
          llmProvider: failingLLM,
          weatherService,
          mapProvider
        }
      ),
    /LLM connection timeout/
  );

  const failedLogs = Array.from(logStore.values()).filter((l) => l.jobId === 'job-fail-1');
  assert.ok(failedLogs.length >= 1);
  const failedGenLog = failedLogs.find((l) => l.operation === 'generate_trip_plan');
  assert.ok(failedGenLog);
  assert.equal(failedGenLog.status, 'failed');
  assert.ok(failedGenLog.traceId);
  assert.ok(failedGenLog.errorCode);
});

test('logging: health endpoints return requestId without leaking database connection secrets', async () => {
  const app = buildApp(
    {},
    {
      isReady: async () => {
        throw new Error('postgres://secret_user:secret_password@db.internal:5432/proddb');
      }
    }
  );

  const res = await app.inject({
    method: 'GET',
    url: '/health/ready'
  });

  assert.equal(res.statusCode, 503);
  const body = res.json();
  assert.equal(body.error.code, 'DATABASE_UNAVAILABLE');
  assert.equal(body.error.message, 'Database unavailable');
  assert.ok(body.requestId);
  assert.equal(JSON.stringify(body).includes('secret_password'), false);

  await app.close();
});
