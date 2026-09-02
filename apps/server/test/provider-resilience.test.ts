import assert from 'node:assert/strict';
import test from 'node:test';
import { ProviderError } from '../src/providers/provider-error.js';
import {
  isRetryableProviderError,
  parseRetryAfterHeader,
  withRetry
} from '../src/providers/retry.js';
import { QWeatherProvider } from '../src/providers/weather/qweather.provider.js';
import { AMapProvider } from '../src/providers/map/amap.provider.js';
import { OpenAICompatibleProvider } from '../src/providers/llm/openai-compatible.provider.js';
import { HttpWechatProvider } from '../src/providers/wechat/wechat.provider.js';
import { PoiRepository } from '../src/modules/pois/poi.repository.js';
import { PoiService } from '../src/modules/pois/poi.service.js';
import { WeatherRepository } from '../src/modules/weather/weather.repository.js';
import { WeatherService } from '../src/modules/weather/weather.service.js';
import { hydrateTripPlanFacts } from '../src/modules/ai/fact-hydrator.js';
import { isRetryableError } from '../src/worker/generation-stage.js';
import type { Poi, TripPlan, WeatherInfo } from '@travel-miniapp/schemas';

// ============================================================================
// 1. Retry-After Header Parsing & Error Classification
// ============================================================================

test('parseRetryAfterHeader: correctly parses seconds, HTTP date, and handles invalid values', () => {
  assert.equal(parseRetryAfterHeader('120'), 120000);
  assert.equal(parseRetryAfterHeader('0'), 0);
  assert.equal(parseRetryAfterHeader('   5   '), 5000);
  assert.equal(parseRetryAfterHeader(''), undefined);
  assert.equal(parseRetryAfterHeader(null), undefined);
  assert.equal(parseRetryAfterHeader('invalid-string'), undefined);

  // Future HTTP Date
  const futureDate = new Date(Date.now() + 60000).toUTCString();
  const parsedMs = parseRetryAfterHeader(futureDate);
  assert.ok(parsedMs !== undefined && parsedMs > 0 && parsedMs <= 60000);

  // Past HTTP Date
  const pastDate = new Date(Date.now() - 60000).toUTCString();
  assert.equal(parseRetryAfterHeader(pastDate), 0);
});

test('ProviderError & isRetryableError: accurate classification of retryable vs non-retryable errors', () => {
  // Retryable: 429, 503, 500, network
  const quotaErr = new ProviderError({
    provider: 'amap',
    code: 'PROVIDER_QUOTA_EXCEEDED',
    statusCode: 429,
    message: 'Rate limit',
    retryable: true,
    retryAfterMs: 3000
  });
  assert.equal(quotaErr.retryable, true);
  assert.equal(isRetryableError(quotaErr), true);
  assert.equal(isRetryableProviderError(quotaErr), true);

  const err503 = new ProviderError({
    provider: 'qweather',
    code: 'WEATHER_UNAVAILABLE',
    statusCode: 503,
    message: 'Service down'
  });
  assert.equal(err503.retryable, true);
  assert.equal(isRetryableError(err503), true);

  const timeoutErr = new ProviderError({
    provider: 'openai_compatible',
    code: 'AI_TIMEOUT',
    statusCode: 503,
    message: 'LLM provider request timed out',
    retryable: true
  });
  assert.equal(timeoutErr.retryable, true);
  assert.equal(isRetryableError(timeoutErr), true);
  assert.equal(isRetryableProviderError(timeoutErr), true);

  // Non-retryable: 401/403 Auth, 400 Validation, 404 Not Found, 502 Auth mapping
  const authErr = new ProviderError({
    provider: 'amap',
    code: 'UNAUTHORIZED',
    statusCode: 502,
    message: 'Invalid API Key',
    retryable: false
  });
  assert.equal(authErr.retryable, false);
  assert.equal(isRetryableError(authErr), false);
  assert.equal(isRetryableProviderError(authErr), false);

  const valErr = new ProviderError({
    provider: 'openai',
    code: 'VALIDATION_ERROR',
    statusCode: 400,
    message: 'Invalid JSON body',
    retryable: false
  });
  assert.equal(valErr.retryable, false);
  assert.equal(isRetryableError(valErr), false);
});

// ============================================================================
// 2. withRetry: Finite Retries, Backoff, No Retry Storms
// ============================================================================

test('withRetry: succeeds on 1st attempt with 0 delays', async () => {
  let callCount = 0;
  const result = await withRetry(async (attempt) => {
    callCount++;
    return `success-${attempt}`;
  });

  assert.equal(result, 'success-1');
  assert.equal(callCount, 1);
});

test('withRetry: retries retryable error with backoff and succeeds on attempt 2', async () => {
  let callCount = 0;
  const delays: number[] = [];

  const result = await withRetry(
    async (attempt) => {
      callCount++;
      if (attempt === 1) {
        throw new ProviderError({
          provider: 'test',
          code: 'PROVIDER_ERROR',
          statusCode: 503,
          message: 'Temporary glitch',
          retryable: true
        });
      }
      return 'recovered';
    },
    {
      maxRetries: 2,
      initialDelayMs: 100,
      backoffFactor: 2,
      sleep: async (ms) => {
        delays.push(ms);
      }
    }
  );

  assert.equal(result, 'recovered');
  assert.equal(callCount, 2);
  assert.deepEqual(delays, [100]);
});

test('withRetry: respects retryAfterMs from ProviderError', async () => {
  let callCount = 0;
  const delays: number[] = [];

  const result = await withRetry(
    async (attempt) => {
      callCount++;
      if (attempt === 1) {
        throw new ProviderError({
          provider: 'test',
          code: 'PROVIDER_QUOTA_EXCEEDED',
          statusCode: 429,
          message: 'Rate limited',
          retryable: true,
          retryAfterMs: 800
        });
      }
      return 'done';
    },
    {
      maxRetries: 2,
      initialDelayMs: 50,
      sleep: async (ms) => {
        delays.push(ms);
      }
    }
  );

  assert.equal(result, 'done');
  assert.equal(callCount, 2);
  assert.deepEqual(delays, [800]);
});

test('withRetry: does NOT retry non-retryable errors (auth/validation/not found)', async () => {
  let callCount = 0;
  const delays: number[] = [];

  await assert.rejects(
    () =>
      withRetry(
        async () => {
          callCount++;
          throw new ProviderError({
            provider: 'test',
            code: 'UNAUTHORIZED',
            statusCode: 502,
            message: 'Bad key',
            retryable: false
          });
        },
        {
          maxRetries: 3,
          sleep: async (ms) => {
            delays.push(ms);
          }
        }
      ),
    (err: any) => err.code === 'UNAUTHORIZED'
  );

  assert.equal(callCount, 1, 'Must NOT retry non-retryable auth error');
  assert.equal(delays.length, 0);
});

test('withRetry: stops after maxRetries and does not cause infinite loop', async () => {
  let callCount = 0;
  const delays: number[] = [];

  await assert.rejects(
    () =>
      withRetry(
        async () => {
          callCount++;
          throw new ProviderError({
            provider: 'test',
            code: 'PROVIDER_ERROR',
            statusCode: 500,
            message: 'Server error',
            retryable: true
          });
        },
        {
          maxRetries: 2,
          initialDelayMs: 10,
          sleep: async (ms) => {
            delays.push(ms);
          }
        }
      ),
    (err: any) => err.code === 'PROVIDER_ERROR'
  );

  assert.equal(callCount, 3, 'Must attempt initial + 2 retries = 3 total');
  assert.equal(delays.length, 2);
});

// ============================================================================
// 3. Provider Integration & Error Classifications
// ============================================================================

test('Providers: normalizes apiHost without https prefix or with trailing slash', async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl = '';

  globalThis.fetch = (async (url: string) => {
    requestedUrl = url;
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => ({
        code: '200',
        updateTime: '2026-09-02T08:00+08:00',
        daily: [
          {
            fxDate: '2026-09-02',
            tempMax: '30',
            tempMin: '20',
            textDay: '晴',
            textNight: '晴'
          }
        ]
      })
    } as any;
  }) as any;

  try {
    const qweather = new QWeatherProvider({
      apiKey: 'test_key',
      apiHost: 'm77mdc57gq.re.qweatherapi.com'
    });

    await qweather.getForecast({
      location: { latitude: 30.65, longitude: 104.06 },
      startDate: '2026-09-02',
      endDate: '2026-09-02'
    });

    assert.ok(requestedUrl.startsWith('https://m77mdc57gq.re.qweatherapi.com/v7/weather/7d'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('QWeatherProvider: retries transient 500 and recovers on 2nd attempt', async () => {
  const originalFetch = globalThis.fetch;
  let fetchAttempts = 0;

  globalThis.fetch = (async () => {
    fetchAttempts++;
    if (fetchAttempts === 1) {
      return {
        ok: false,
        status: 500,
        headers: new Headers()
      } as any;
    }
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => ({
        code: '200',
        updateTime: '2026-09-01T08:00+08:00',
        daily: [
          {
            fxDate: '2026-09-01',
            tempMax: '28',
            tempMin: '19',
            textDay: '晴',
            textNight: '晴',
            precip: '0.0'
          }
        ]
      })
    } as any;
  }) as any;

  try {
    const provider = new QWeatherProvider({
      apiKey: 'test_key',
      retryOptions: { maxRetries: 1, initialDelayMs: 0, sleep: async () => {} }
    });

    const res = await provider.getForecast({
      location: { latitude: 30.65, longitude: 104.06 },
      startDate: '2026-09-01',
      endDate: '2026-09-01'
    });

    assert.equal(fetchAttempts, 2);
    assert.equal(res.daily.length, 1);
    assert.equal(res.daily[0].condition, '晴');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('AMapProvider: retries transient ACCESS_TOO_FREQUENT (10045) and recovers', async () => {
  const originalFetch = globalThis.fetch;
  let fetchAttempts = 0;

  globalThis.fetch = (async () => {
    fetchAttempts++;
    if (fetchAttempts === 1) {
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({
          status: '0',
          infocode: '10045',
          info: 'ACCESS_TOO_FREQUENT'
        })
      } as any;
    }
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => ({
        status: '1',
        infocode: '10000',
        info: 'OK',
        geocodes: [
          {
            formatted_address: '四川省成都市',
            citycode: '028',
            adcode: '510100',
            location: '104.066541,30.572269'
          }
        ]
      })
    } as any;
  }) as any;

  try {
    const provider = new AMapProvider({
      apiKey: 'test_key',
      retryOptions: { maxRetries: 1, initialDelayMs: 0, sleep: async () => {} }
    });

    const dest = await provider.normalizeDestination('成都市');
    assert.equal(fetchAttempts, 2);
    assert.equal(dest.adcode, '510100');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('OpenAICompatibleProvider: retries transient 429 rate limit with Retry-After', async () => {
  const originalFetch = globalThis.fetch;
  let fetchAttempts = 0;

  globalThis.fetch = (async () => {
    fetchAttempts++;
    if (fetchAttempts === 1) {
      const headers = new Headers();
      headers.set('Retry-After', '1');
      return new Response(JSON.stringify({ error: { message: 'rate limit' } }), {
        status: 429,
        headers
      });
    }
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ summary: 'ok plan' }) } }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }) as any;

  try {
    const provider = new OpenAICompatibleProvider({
      apiKey: 'test_key',
      retryOptions: { maxRetries: 1, initialDelayMs: 0, sleep: async () => {} }
    });

    const res = await provider.generateStructured({
      systemPrompt: 'sys',
      userPrompt: 'user',
      schema: { type: 'object' }
    });

    assert.equal(fetchAttempts, 2);
    assert.deepEqual(res.data, { summary: 'ok plan' });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('HttpWechatProvider: retries errcode -1 system busy and recovers', async () => {
  const originalFetch = globalThis.fetch;
  let fetchAttempts = 0;

  globalThis.fetch = (async () => {
    fetchAttempts++;
    if (fetchAttempts === 1) {
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({ errcode: -1, errmsg: 'system busy' })
      } as any;
    }
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => ({ openid: 'wx_user_123', unionid: 'wx_union_456' })
    } as any;
  }) as any;

  try {
    const provider = new HttpWechatProvider({
      appId: 'test_app_id',
      appSecret: 'test_app_secret',
      retryOptions: { maxRetries: 1, initialDelayMs: 0, sleep: async () => {} }
    });

    const session = await provider.code2Session('mock_code');
    assert.equal(fetchAttempts, 2);
    assert.equal(session.openid, 'wx_user_123');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// ============================================================================
// 4. Stale Cache Degradation & Data Notices
// ============================================================================

test('PoiService: falls back to stale cache when MapProvider fails', async () => {
  const mockRepo = {
    findFreshPois: async () => [],
    findFreshPoisByKeyword: async () => [],
    findFreshPoiById: async () => null,
    findPoisAllowStale: async (adcode: string) => [
      {
        id: 'poi-1',
        provider: 'amap',
        providerPoiId: 'B001',
        cityAdcode: adcode,
        cityName: '成都市',
        name: '历史缓存景点',
        address: '历史路1号',
        latitude: '30.65',
        longitude: '104.06',
        category: 'attraction',
        description: null,
        businessHours: null,
        rating: '4.5',
        images: [],
        tags: [],
        rawPayload: null,
        fetchedAt: new Date(Date.now() - 30 * 86400000),
        expiresAt: new Date(Date.now() - 10 * 86400000),
        createdAt: new Date(),
        updatedAt: new Date()
      }
    ],
    upsertPois: async () => {}
  } as unknown as PoiRepository;

  const mockMapProvider = {
    normalizeDestination: async () => ({
      name: '四川省成都市',
      adcode: '510100',
      cityCode: '028',
      location: { latitude: 30.65, longitude: 104.06 }
    }),
    searchPois: async () => {
      throw new ProviderError({
        provider: 'amap',
        code: 'PROVIDER_ERROR',
        statusCode: 503,
        message: 'AMap unavailable'
      });
    },
    getPoi: async () => null
  };

  const poiService = new PoiService(mockMapProvider as any, mockRepo);
  const result = await poiService.searchPois({ destination: '成都市' });

  assert.equal(result.length, 1);
  assert.equal(result[0].name, '历史缓存景点');
  assert.equal((result[0] as any).isStale, true);
});

test('WeatherService: falls back to stale cache when WeatherProvider fails', async () => {
  const mockRepo = {
    findFreshCache: async () => [],
    findStaleCache: async (provider: string, locationKey: string, dates: string[]) => [
      {
        id: 'w-1',
        provider,
        locationKey,
        weatherDate: dates[0],
        weatherType: 'forecast',
        payload: {
          date: dates[0],
          weatherType: 'forecast',
          condition: '阴',
          tempMinC: 15,
          tempMaxC: 22,
          precipitationMm: 0,
          windScale: '1-2级',
          airQuality: null,
          sourceName: '和风天气',
          sourceUpdatedAt: new Date().toISOString(),
          confidenceNote: '官方多日天气预报'
        } as WeatherInfo,
        sourceUpdatedAt: new Date(),
        fetchedAt: new Date(),
        expiresAt: new Date(Date.now() - 3600000) // expired
      }
    ],
    upsertWeatherCache: async () => {},
    findClimateNormal: async () => null
  } as unknown as WeatherRepository;

  const mockWeatherProvider = {
    getForecast: async () => {
      throw new ProviderError({
        provider: 'qweather',
        code: 'WEATHER_UNAVAILABLE',
        statusCode: 503,
        message: 'Weather service timeout'
      });
    }
  };

  const weatherService = new WeatherService(mockWeatherProvider as any, mockRepo);
  const result = await weatherService.getWeather({
    location: { latitude: 30.65, longitude: 104.06 },
    startDate: '2026-09-01',
    endDate: '2026-09-01'
  });

  assert.equal(result.length, 1);
  assert.equal(result[0].condition, '阴');
  assert.ok(result[0].confidenceNote?.includes('历史缓存'));
});

test('hydrateTripPlanFacts: emits all Section 19 degradation DataNotices', () => {
  const mockPlan: TripPlan = {
    schemaVersion: 1,
    destination: {
      name: '成都市',
      adcode: '510100',
      cityCode: '028',
      location: { latitude: 30.65, longitude: 104.06 }
    },
    startDate: '2026-09-01',
    endDate: '2026-09-02',
    peopleCount: 2,
    preferences: ['culture', 'history'],
    pace: 'normal',
    weather: [
      {
        date: '2026-09-01',
        weatherType: 'climate_reference',
        condition: '常年参考',
        tempMinC: 18,
        tempMaxC: 26,
        precipitationMm: 2,
        windScale: null,
        airQuality: null,
        sourceName: '气候常年值',
        sourceUpdatedAt: new Date().toISOString(),
        confidenceNote: '常年值参考'
      },
      {
        date: '2026-09-02',
        weatherType: 'unavailable',
        condition: '无天气数据',
        tempMinC: null,
        tempMaxC: null,
        precipitationMm: null,
        windScale: null,
        airQuality: null,
        sourceName: '系统',
        sourceUpdatedAt: new Date().toISOString(),
        confidenceNote: '无数据'
      }
    ],
    accommodation: [],
    days: [
      {
        date: '2026-09-01',
        dayIndex: 1,
        weatherDate: '2026-09-01',
        summary: 'D1',
        items: [
          {
            clientId: 'item-1',
            type: 'attraction',
            poiId: 'B001',
            name: '武侯祠',
            startTime: '09:00',
            endTime: '11:00',
            description: 'desc',
            recommendationReason: 'reason',
            costBasis: 'model_estimate',
            businessHoursStatus: 'unknown',
            tips: []
          },
          {
            clientId: 'item-2',
            type: 'food',
            poiId: 'B002',
            name: '锦里小吃',
            startTime: '11:30',
            endTime: '13:00',
            description: 'desc',
            recommendationReason: 'reason',
            costBasis: 'model_estimate',
            businessHoursStatus: 'unknown',
            tips: []
          }
        ]
      }
    ],
    budget: {
      totalEstimatedCny: 500,
      currency: 'CNY',
      perPersonEstimatedCny: 250,
      categories: [],
      notes: []
    },
    transportation: [],
    tips: [],
    dataNotices: []
  };

  const stalePoi: Poi = {
    provider: 'amap',
    providerPoiId: 'B001',
    cityAdcode: '510100',
    cityName: '成都市',
    name: '武侯祠',
    address: '武侯祠大街',
    location: { latitude: 30.64, longitude: 104.04 },
    category: 'attraction',
    description: null,
    businessHours: null,
    rating: 4.8,
    images: [],
    tags: []
  };
  (stalePoi as any).isStale = true;

  const poi2: Poi = {
    provider: 'amap',
    providerPoiId: 'B002',
    cityAdcode: '510100',
    cityName: '成都市',
    name: '锦里小吃',
    address: '锦里街',
    location: { latitude: 30.65, longitude: 104.05 },
    category: 'food',
    description: null,
    businessHours: null,
    rating: 4.6,
    images: [],
    tags: []
  };

  const hydrated = hydrateTripPlanFacts({
    rawPlan: mockPlan,
    destination: mockPlan.destination,
    startDate: mockPlan.startDate,
    endDate: mockPlan.endDate,
    peopleCount: mockPlan.peopleCount,
    weatherList: mockPlan.weather,
    candidatePois: [stalePoi, poi2],
    routeLegs: undefined
  });

  const noticeTypes = hydrated.plan.dataNotices.map((n) => n.type);

  // Assert all degradation notices are emitted
  assert.ok(noticeTypes.includes('weather_climate_reference'), 'Must include climate reference notice');
  assert.ok(noticeTypes.includes('weather_unavailable'), 'Must include weather unavailable notice');
  assert.ok(noticeTypes.includes('route_estimated_distance_only'), 'Must include estimated route notice');
  assert.ok(noticeTypes.includes('business_hours_unverified'), 'Must include unverified business hours notice');
  assert.ok(noticeTypes.includes('poi_data_stale'), 'Must include stale POI data notice');
});
