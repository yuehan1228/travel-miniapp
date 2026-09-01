import assert from 'node:assert/strict';
import test from 'node:test';
import { getTableColumns } from 'drizzle-orm';
import { createDatabase } from '../src/db/client.js';
import { climateNormals, weatherCache, type ClimateNormalRecord, type NewClimateNormalRecord, type NewWeatherCacheRecord, type WeatherCacheRecord } from '../src/db/schema/weather.js';
import { WeatherRepository } from '../src/modules/weather/weather.repository.js';
import { WeatherService, generateDateRange, formatLocationKey } from '../src/modules/weather/weather.service.js';
import type { WeatherForecastInput, WeatherProvider, WeatherResult } from '../src/providers/weather/weather-provider.js';
import { AppError } from '../src/errors.js';

class MockWeatherRepository extends WeatherRepository {
  public cacheStore = new Map<string, WeatherCacheRecord>();
  public climateStore = new Map<string, ClimateNormalRecord>();

  constructor() {
    super({} as any);
  }

  override async findFreshCache(
    provider: string,
    locationKey: string,
    dates: string[],
    now: Date = new Date()
  ): Promise<WeatherCacheRecord[]> {
    const results: WeatherCacheRecord[] = [];
    for (const date of dates) {
      for (const [key, record] of this.cacheStore.entries()) {
        if (
          record.provider === provider &&
          record.locationKey === locationKey &&
          record.weatherDate === date &&
          record.expiresAt > now
        ) {
          results.push(record);
        }
      }
    }
    return results;
  }

  override async findStaleCache(
    provider: string,
    locationKey: string,
    dates: string[]
  ): Promise<WeatherCacheRecord[]> {
    const results: WeatherCacheRecord[] = [];
    for (const date of dates) {
      for (const [key, record] of this.cacheStore.entries()) {
        if (
          record.provider === provider &&
          record.locationKey === locationKey &&
          record.weatherDate === date
        ) {
          results.push(record);
        }
      }
    }
    return results;
  }

  override async upsertWeatherCache(records: NewWeatherCacheRecord[]): Promise<void> {
    for (const r of records) {
      const key = `${r.provider}:${r.locationKey}:${r.weatherDate}:${r.weatherType}`;
      this.cacheStore.set(key, {
        id: `cache-${key}`,
        provider: r.provider,
        locationKey: r.locationKey,
        weatherDate: r.weatherDate,
        weatherType: r.weatherType,
        payload: r.payload,
        sourceUpdatedAt: r.sourceUpdatedAt,
        fetchedAt: r.fetchedAt ?? new Date(),
        expiresAt: r.expiresAt
      });
    }
  }

  override async findClimateNormal(
    locationKey: string,
    month: number,
    version?: string
  ): Promise<ClimateNormalRecord | null> {
    for (const record of this.climateStore.values()) {
      if (record.locationKey === locationKey && record.month === month) {
        if (!version || record.version === version) {
          return record;
        }
      }
    }
    return null;
  }

  override async insertClimateNormals(records: NewClimateNormalRecord[]): Promise<void> {
    for (const r of records) {
      const key = `${r.locationKey}:${r.month}:${r.version}`;
      this.climateStore.set(key, {
        id: `climate-${key}`,
        locationKey: r.locationKey,
        month: r.month,
        payload: r.payload,
        sourceName: r.sourceName,
        sourceUrl: r.sourceUrl,
        referencePeriod: r.referencePeriod,
        version: r.version,
        importedAt: r.importedAt ?? new Date()
      });
    }
  }
}

class TrackedWeatherProvider implements WeatherProvider {
  public callCount = 0;
  public lastInput: WeatherForecastInput | null = null;

  constructor(
    private readonly handler: (input: WeatherForecastInput) => Promise<WeatherResult>
  ) {}

  async getForecast(input: WeatherForecastInput): Promise<WeatherResult> {
    this.callCount++;
    this.lastInput = input;
    return this.handler(input);
  }
}

test('weather schema: definitions meet Section 15 requirements', () => {
  const cacheCols = getTableColumns(weatherCache);
  assert.ok(cacheCols.id, 'weather_cache.id exists');
  assert.ok(cacheCols.provider, 'weather_cache.provider exists');
  assert.ok(cacheCols.locationKey, 'weather_cache.location_key exists');
  assert.ok(cacheCols.weatherDate, 'weather_cache.weather_date exists');
  assert.ok(cacheCols.weatherType, 'weather_cache.weather_type exists');
  assert.ok(cacheCols.payload, 'weather_cache.payload exists');
  assert.ok(cacheCols.sourceUpdatedAt, 'weather_cache.source_updated_at exists');
  assert.ok(cacheCols.fetchedAt, 'weather_cache.fetched_at exists');
  assert.ok(cacheCols.expiresAt, 'weather_cache.expires_at exists');

  const climateCols = getTableColumns(climateNormals);
  assert.ok(climateCols.id, 'climate_normals.id exists');
  assert.ok(climateCols.locationKey, 'climate_normals.location_key exists');
  assert.ok(climateCols.month, 'climate_normals.month exists');
  assert.ok(climateCols.payload, 'climate_normals.payload exists');
  assert.ok(climateCols.sourceName, 'climate_normals.source_name exists');
  assert.ok(climateCols.sourceUrl, 'climate_normals.source_url exists');
  assert.ok(climateCols.referencePeriod, 'climate_normals.reference_period exists');
  assert.ok(climateCols.version, 'climate_normals.version exists');
  assert.ok(climateCols.importedAt, 'climate_normals.imported_at exists');
});

test('WeatherService: cache miss calls provider and saves to cache', async () => {
  const repo = new MockWeatherRepository();
  const provider = new TrackedWeatherProvider(async (input) => ({
    location: input.location,
    daily: [
      {
        date: '2026-09-01',
        weatherType: 'forecast',
        condition: '晴',
        tempMinC: 18,
        tempMaxC: 28,
        precipitationMm: 0,
        windScale: '2级',
        airQuality: '优',
        sourceName: '和风天气',
        sourceUpdatedAt: '2026-09-01T06:00:00.000Z',
        confidenceNote: '官方多日预报'
      }
    ],
    coverage: { minDate: '2026-09-01', maxDate: '2026-09-01' }
  }));

  const service = new WeatherService(provider, repo);
  const result = await service.getWeather({
    location: { latitude: 30.65, longitude: 104.06 },
    startDate: '2026-09-01',
    endDate: '2026-09-01'
  });

  assert.equal(provider.callCount, 1);
  assert.equal(result.length, 1);
  assert.equal(result[0].date, '2026-09-01');
  assert.equal(result[0].weatherType, 'forecast');
  assert.equal(result[0].condition, '晴');

  // Verify cache saved
  const cached = await repo.findFreshCache('qweather', '104.06,30.65', ['2026-09-01']);
  assert.equal(cached.length, 1);
  assert.equal(cached[0].weatherType, 'forecast');
});

test('WeatherService: cache hit returns cached data and DOES NOT call provider', async () => {
  const repo = new MockWeatherRepository();
  const provider = new TrackedWeatherProvider(async () => {
    throw new Error('Provider should not be called on cache hit');
  });

  // Pre-populate fresh cache
  await repo.upsertWeatherCache([
    {
      provider: 'qweather',
      locationKey: '104.06,30.65',
      weatherDate: '2026-09-01',
      weatherType: 'forecast',
      payload: {
        date: '2026-09-01',
        weatherType: 'forecast',
        condition: '多云',
        tempMinC: 19,
        tempMaxC: 27,
        precipitationMm: 0,
        windScale: '1级',
        airQuality: '良',
        sourceName: '和风天气',
        sourceUpdatedAt: '2026-09-01T00:00:00.000Z',
        confidenceNote: '从缓存获取'
      },
      sourceUpdatedAt: new Date(),
      expiresAt: new Date(Date.now() + 3600 * 1000)
    }
  ]);

  const service = new WeatherService(provider, repo);
  const result = await service.getWeather({
    location: { latitude: 30.65, longitude: 104.06 },
    startDate: '2026-09-01',
    endDate: '2026-09-01'
  });

  // Acceptance criteria: cache hit does not call Provider
  assert.equal(provider.callCount, 0, 'Provider must not be called when cache hits');
  assert.equal(result.length, 1);
  assert.equal(result[0].date, '2026-09-01');
  assert.equal(result[0].condition, '多云');
});

test('WeatherService: stale cache triggers provider refresh', async () => {
  const repo = new MockWeatherRepository();
  const provider = new TrackedWeatherProvider(async (input) => ({
    location: input.location,
    daily: [
      {
        date: '2026-09-01',
        weatherType: 'forecast',
        condition: '雷阵雨',
        tempMinC: 21,
        tempMaxC: 30,
        precipitationMm: 15,
        windScale: '4级',
        airQuality: '优',
        sourceName: '和风天气',
        sourceUpdatedAt: '2026-09-01T08:00:00.000Z',
        confidenceNote: '刷新后的预报'
      }
    ],
    coverage: { minDate: '2026-09-01', maxDate: '2026-09-01' }
  }));

  // Pre-populate EXPIRED cache (1 hour ago)
  await repo.upsertWeatherCache([
    {
      provider: 'qweather',
      locationKey: '104.06,30.65',
      weatherDate: '2026-09-01',
      weatherType: 'forecast',
      payload: {
        date: '2026-09-01',
        weatherType: 'forecast',
        condition: '晴',
        tempMinC: 18,
        tempMaxC: 26,
        precipitationMm: 0,
        windScale: '1级',
        airQuality: '优',
        sourceName: '和风天气',
        sourceUpdatedAt: '2026-09-01T00:00:00.000Z',
        confidenceNote: '旧预报'
      },
      sourceUpdatedAt: new Date(Date.now() - 7200 * 1000),
      expiresAt: new Date(Date.now() - 3600 * 1000)
    }
  ]);

  const service = new WeatherService(provider, repo);
  const result = await service.getWeather({
    location: { latitude: 30.65, longitude: 104.06 },
    startDate: '2026-09-01',
    endDate: '2026-09-01'
  });

  assert.equal(provider.callCount, 1, 'Provider must be called when cache is expired');
  assert.equal(result[0].condition, '雷阵雨');
  assert.equal(result[0].precipitationMm, 15);
});

test('WeatherService: future dates beyond coverage degrade to climate_reference, never forecast', async () => {
  const repo = new MockWeatherRepository();
  // Provider only has forecast up to 2026-09-02 (e.g. 2 days ahead)
  const provider = new TrackedWeatherProvider(async (input) => ({
    location: input.location,
    daily: [
      {
        date: '2026-09-01',
        weatherType: 'forecast',
        condition: '晴',
        tempMinC: 20,
        tempMaxC: 29,
        precipitationMm: 0,
        windScale: '2级',
        airQuality: '优',
        sourceName: '和风天气',
        sourceUpdatedAt: '2026-09-01T06:00:00.000Z',
        confidenceNote: '实时预报'
      }
    ],
    coverage: { minDate: '2026-09-01', maxDate: '2026-09-01' }
  }));

  // Seed climate normal for September (month 9)
  await repo.insertClimateNormals([
    {
      locationKey: '104.06,30.65',
      month: 9,
      payload: {
        condition: '常年温和秋雨',
        tempMinC: 18,
        tempMaxC: 26,
        precipitationMm: 60,
        windScale: '1-2级',
        airQuality: '良'
      },
      sourceName: '国家气象科学数据中心',
      sourceUrl: 'http://data.cma.cn/normals_1991_2020',
      referencePeriod: '1991-2020',
      version: 'v1.0'
    }
  ]);

  const service = new WeatherService(provider, repo);
  const result = await service.getWeather({
    location: { latitude: 30.65, longitude: 104.06 },
    startDate: '2026-09-01',
    endDate: '2026-09-02'
  });

  assert.equal(result.length, 2);

  // Day 1: within forecast coverage
  assert.equal(result[0].date, '2026-09-01');
  assert.equal(result[0].weatherType, 'forecast');
  assert.equal(result[0].condition, '晴');

  // Day 2: beyond forecast coverage -> MUST be climate_reference, NEVER forecast
  assert.equal(result[1].date, '2026-09-02');
  assert.equal(result[1].weatherType, 'climate_reference', 'Future date must NOT be marked as forecast');
  assert.equal(result[1].tempMinC, 18);
  assert.equal(result[1].tempMaxC, 26);
  assert.equal(result[1].precipitationMm, 60);
  assert.equal(result[1].sourceName, '国家气象科学数据中心');
  assert.ok(result[1].confidenceNote?.includes('1991-2020'), 'Must track source period');
  assert.ok(result[1].confidenceNote?.includes('v1.0'), 'Must track source version');
});

test('WeatherService: future dates with NO climate normals degrade to unavailable without fake numbers', async () => {
  const repo = new MockWeatherRepository();
  // Provider returns empty forecast for far-future dates
  const provider = new TrackedWeatherProvider(async (input) => ({
    location: input.location,
    daily: [],
    coverage: { minDate: '2026-09-01', maxDate: '2026-09-03' }
  }));

  // No climate data seeded
  const service = new WeatherService(provider, repo);
  const result = await service.getWeather({
    location: { latitude: 39.90, longitude: 116.40 },
    startDate: '2026-10-15',
    endDate: '2026-10-16'
  });

  assert.equal(result.length, 2);
  for (const item of result) {
    assert.equal(item.weatherType, 'unavailable');
    assert.equal(item.tempMinC, null, 'Must not fabricate temperature');
    assert.equal(item.tempMaxC, null, 'Must not fabricate temperature');
    assert.equal(item.precipitationMm, null, 'Must not fabricate precipitation');
    assert.ok(item.confidenceNote?.includes('3-7 天'));
  }
});

test('WeatherService: handles validation error on invalid date range', async () => {
  const repo = new MockWeatherRepository();
  const provider = new TrackedWeatherProvider(async () => ({
    location: { latitude: 0, longitude: 0 },
    daily: []
  }));

  const service = new WeatherService(provider, repo);
  await assert.rejects(
    () => service.getWeather({
      location: { latitude: 30.65, longitude: 104.06 },
      startDate: '2026-09-10',
      endDate: '2026-09-01'
    }),
    (err: any) => {
      assert.ok(err instanceof AppError);
      assert.equal(err.code, 'VALIDATION_ERROR');
      return true;
    }
  );
});

// Live PostgreSQL integration test if DATABASE_URL is accessible
const liveDbUrl = process.env.DATABASE_URL || process.env.TEST_DATABASE_URL;

test('live PostgreSQL integration test for weather_cache and climate_normals', { skip: !liveDbUrl }, async (t) => {
  if (!liveDbUrl) return;

  const { db, close } = createDatabase(liveDbUrl);
  t.after(async () => {
    await close();
  });

  const repo = new WeatherRepository(db);
  const testLocKey = `test_${Date.now()}`;

  // 1. Insert climate normal
  await repo.insertClimateNormals([
    {
      locationKey: testLocKey,
      month: 9,
      payload: {
        condition: '常年温和',
        tempMinC: 17,
        tempMaxC: 25,
        precipitationMm: 50
      },
      sourceName: '国家气象局测试源',
      sourceUrl: 'http://test.cma.cn',
      referencePeriod: '1991-2020',
      version: 'v1.0'
    }
  ]);

  const fetchedClimate = await repo.findClimateNormal(testLocKey, 9);
  assert.ok(fetchedClimate);
  assert.equal(fetchedClimate.locationKey, testLocKey);
  assert.equal(fetchedClimate.month, 9);
  assert.equal(fetchedClimate.sourceName, '国家气象局测试源');

  // 2. Upsert weather cache
  await repo.upsertWeatherCache([
    {
      provider: 'test_provider',
      locationKey: testLocKey,
      weatherDate: '2026-09-01',
      weatherType: 'forecast',
      payload: {
        date: '2026-09-01',
        weatherType: 'forecast',
        condition: '晴',
        tempMinC: 18,
        tempMaxC: 28,
        precipitationMm: 0,
        windScale: '2级',
        airQuality: '优',
        sourceName: '和风天气',
        sourceUpdatedAt: new Date().toISOString(),
        confidenceNote: '实时预报'
      },
      sourceUpdatedAt: new Date(),
      expiresAt: new Date(Date.now() + 3600 * 1000)
    }
  ]);

  const cachedList = await repo.findFreshCache('test_provider', testLocKey, ['2026-09-01']);
  assert.equal(cachedList.length, 1);
  assert.equal(cachedList[0].weatherType, 'forecast');
  assert.equal(cachedList[0].payload.condition, '晴');
});

