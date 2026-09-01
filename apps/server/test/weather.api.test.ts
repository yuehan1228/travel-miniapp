import assert from 'node:assert/strict';
import test from 'node:test';
import type { WeatherInfo } from '@travel-miniapp/schemas';
import { buildApp } from '../src/app.js';
import { signJwt } from '../src/modules/auth/jwt.js';
import { WeatherRepository } from '../src/modules/weather/weather.repository.js';
import { WeatherService } from '../src/modules/weather/weather.service.js';
import {
  evaluateWeatherConstraints,
  DEFAULT_WEATHER_RULES_CONFIG
} from '../src/modules/weather/weather.rules.js';
import type { WeatherForecastInput, WeatherProvider, WeatherResult } from '../src/providers/weather/weather-provider.js';
import type { Database } from '../src/db/client.js';

const TEST_SECRET = 'weather_api_test_jwt_secret_32_bytes_long!!';
const TEST_USER_ID = '22222222-2222-2222-2222-222222222222';

function generateAuthHeader(userId = TEST_USER_ID): string {
  const { token } = signJwt({ sub: userId, openid: 'wx-test-openid' }, TEST_SECRET, 3600);
  return `Bearer ${token}`;
}

class StubRepoForApi extends WeatherRepository {
  public cache = new Map<string, any>();
  public climate = new Map<string, any>();

  constructor() {
    super({} as any);
  }

  override async findFreshCache(provider: string, locationKey: string, dates: string[], now: Date = new Date()) {
    const res: any[] = [];
    for (const d of dates) {
      const k = `${provider}:${locationKey}:${d}`;
      const item = this.cache.get(k);
      if (item && item.expiresAt > now) {
        res.push(item);
      }
    }
    return res;
  }

  override async findStaleCache(provider: string, locationKey: string, dates: string[]) {
    const res: any[] = [];
    for (const d of dates) {
      const k = `${provider}:${locationKey}:${d}`;
      const item = this.cache.get(k);
      if (item) {
        res.push(item);
      }
    }
    return res;
  }

  override async upsertWeatherCache(records: any[]) {
    for (const r of records) {
      const k = `${r.provider}:${r.locationKey}:${r.weatherDate}`;
      this.cache.set(k, r);
    }
  }

  override async findClimateNormal(locationKey: string, month: number) {
    const k = `${locationKey}:${month}`;
    return this.climate.get(k) ?? null;
  }
}

class MockApiWeatherProvider implements WeatherProvider {
  public shouldFail = false;

  async getForecast(input: WeatherForecastInput): Promise<WeatherResult> {
    if (this.shouldFail) {
      throw new Error('Weather upstream 503 gateway failure');
    }

    return {
      location: input.location,
      daily: [
        {
          date: '2026-09-01',
          weatherType: 'forecast',
          condition: '多云转小雨',
          tempMinC: 20,
          tempMaxC: 28,
          precipitationMm: 3.5,
          windScale: '2级',
          airQuality: '良',
          sourceName: '和风天气',
          sourceUpdatedAt: '2026-09-01T08:00:00.000Z',
          confidenceNote: '官方预报'
        }
      ],
      coverage: { minDate: '2026-09-01', maxDate: '2026-09-01' }
    };
  }
}

function createTestApp(provider: WeatherProvider, repo: WeatherRepository) {
  const mockDb: Database = {
    db: {} as any,
    isReady: async () => {},
    close: async () => {}
  };

  const weatherService = new WeatherService(provider, repo);

  const app = buildApp({}, {
    database: mockDb,
    weatherService,
    config: {
      jwtSecret: TEST_SECRET,
      jwtExpiresInSeconds: 3600
    }
  });

  return app;
}

test('GET /weather: enforces authentication', async () => {
  const repo = new StubRepoForApi();
  const provider = new MockApiWeatherProvider();
  const app = createTestApp(provider, repo);

  const res = await app.inject({
    method: 'GET',
    url: '/api/v1/weather?destination=成都&startDate=2026-09-01&endDate=2026-09-01'
  });

  assert.equal(res.statusCode, 401);
  const body = res.json();
  assert.equal(body.error.code, 'UNAUTHORIZED');
});

test('GET /weather: validates required query params and date format', async () => {
  const repo = new StubRepoForApi();
  const provider = new MockApiWeatherProvider();
  const app = createTestApp(provider, repo);

  // Missing destination
  const res1 = await app.inject({
    method: 'GET',
    url: '/api/v1/weather?startDate=2026-09-01&endDate=2026-09-01',
    headers: { authorization: generateAuthHeader() }
  });
  assert.equal(res1.statusCode, 400);
  assert.equal(res1.json().error.code, 'VALIDATION_ERROR');

  // Invalid date format
  const res2 = await app.inject({
    method: 'GET',
    url: '/api/v1/weather?destination=北京&startDate=invalid-date&endDate=2026-09-01',
    headers: { authorization: generateAuthHeader() }
  });
  assert.equal(res2.statusCode, 400);
  assert.equal(res2.json().error.code, 'VALIDATION_ERROR');
});

test('GET /weather: successfully returns weather forecast envelope', async () => {
  const repo = new StubRepoForApi();
  const provider = new MockApiWeatherProvider();
  const app = createTestApp(provider, repo);

  const res = await app.inject({
    method: 'GET',
    url: '/api/v1/weather?destination=成都&startDate=2026-09-01&endDate=2026-09-01',
    headers: { authorization: generateAuthHeader() }
  });

  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.ok(body.requestId);
  assert.ok(Array.isArray(body.data.items));
  assert.equal(body.data.items.length, 1);

  const item = body.data.items[0];
  assert.equal(item.date, '2026-09-01');
  assert.equal(item.weatherType, 'forecast');
  assert.equal(item.condition, '多云转小雨');
  assert.equal(item.precipitationMm, 3.5);
  assert.equal(item.sourceName, '和风天气');
});

test('GET /weather: distinguishes forecast, climate_reference, and unavailable responses', async () => {
  const repo = new StubRepoForApi();
  // Seed climate normal for September (month 9)
  repo.climate.set('104.07,30.57:9', {
    locationKey: '104.07,30.57',
    month: 9,
    payload: {
      condition: '常年温和秋季',
      tempMinC: 18,
      tempMaxC: 25,
      precipitationMm: 50
    },
    sourceName: '国家气象科学数据中心',
    sourceUrl: 'http://data.cma.cn',
    referencePeriod: '1991-2020',
    version: 'v1.0',
    importedAt: new Date('2026-08-01T00:00:00Z')
  });

  const provider = new MockApiWeatherProvider();
  // Provider only covers 2026-09-01
  const app = createTestApp(provider, repo);

  // Request 2 days:
  // Day 1: 2026-09-01 (in forecast coverage -> forecast)
  // Day 2: 2026-09-02 (beyond coverage, has climate normal -> climate_reference)
  const res = await app.inject({
    method: 'GET',
    url: '/api/v1/weather?destination=成都&startDate=2026-09-01&endDate=2026-09-02',
    headers: { authorization: generateAuthHeader() }
  });

  assert.equal(res.statusCode, 200);
  const items: WeatherInfo[] = res.json().data.items;
  assert.equal(items.length, 2);

  // Day 1: forecast
  assert.equal(items[0].weatherType, 'forecast');
  assert.equal(items[0].sourceName, '和风天气');

  // Day 2: climate_reference
  assert.equal(items[1].weatherType, 'climate_reference');
  assert.equal(items[1].sourceName, '国家气象科学数据中心');
  assert.ok(items[1].confidenceNote?.includes('1991-2020'));
});

test('WeatherService: evaluateWeatherConstraints outputs deterministic rules and plan context', async () => {
  const repo = new StubRepoForApi();
  const provider = new MockApiWeatherProvider();
  const service = new WeatherService(provider, repo);

  const context = await service.getWeatherPlanContext({
    location: { latitude: 30.57, longitude: 104.07 },
    startDate: '2026-09-01',
    endDate: '2026-09-01'
  });

  assert.equal(context.daily.length, 1);
  assert.equal(context.evaluations.length, 1);

  const evalItem = context.evaluations[0];
  // Rain keyword + precipitation detected
  assert.ok(evalItem.tags.includes('rain'));
  assert.equal(evalItem.indoorRecommended, true);
  assert.ok(evalItem.advice.some((a) => a.includes('室内')));
  assert.ok(evalItem.promptGuidance?.includes('室内景点'));
  assert.ok(context.summaryNotices.length > 0);
});

test('WeatherService: degrades gracefully on upstream failure without crashing', async () => {
  const repo = new StubRepoForApi();
  const provider = new MockApiWeatherProvider();
  provider.shouldFail = true; // Upstream 503

  const service = new WeatherService(provider, repo);
  const result = await service.getWeather({
    location: { latitude: 39.90, longitude: 116.40 },
    startDate: '2026-09-01',
    endDate: '2026-09-01'
  });

  // Degradation to unavailable when upstream fails and no climate data exists
  assert.equal(result.length, 1);
  assert.equal(result[0].weatherType, 'unavailable');
  assert.equal(result[0].tempMinC, null);
  assert.ok(result[0].confidenceNote?.includes('3-7 天'));
});

