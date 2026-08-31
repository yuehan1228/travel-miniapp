import assert from 'node:assert/strict';
import test from 'node:test';
import { AppError } from '../src/errors.js';
import { QWeatherProvider } from '../src/providers/weather/qweather.provider.js';

const MOCK_API_KEY = 'secret_test_key_12345';

const sampleQWeatherResponse = {
  code: '200',
  updateTime: '2026-09-01T08:00+08:00',
  fxLink: 'https://www.qweather.com/mock',
  daily: [
    {
      fxDate: '2026-09-01',
      tempMax: '29',
      tempMin: '20',
      textDay: '多云',
      textNight: '晴',
      precip: '0.0',
      windScaleDay: '1-2',
      windDirDay: '南风'
    },
    {
      fxDate: '2026-09-02',
      tempMax: '26',
      tempMin: '19',
      textDay: '小雨',
      textNight: '中雨',
      precip: '8.5',
      windScaleDay: '3-4',
      windDirDay: '东北风'
    },
    {
      fxDate: '2026-09-03',
      tempMax: '24',
      tempMin: '18',
      textDay: '阴',
      textNight: '多云',
      precip: '0.5',
      windScaleDay: '2',
      windDirDay: '东风'
    }
  ]
};

test('QWeatherProvider: standardizes valid multi-day forecast and computes coverage', async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl = '';

  globalThis.fetch = (async (url: any) => {
    requestedUrl = url.toString();
    return {
      ok: true,
      status: 200,
      json: async () => sampleQWeatherResponse
    } as any;
  }) as any;

  try {
    const provider = new QWeatherProvider({
      apiKey: MOCK_API_KEY,
      apiHost: 'https://api.qweather.com',
      forecastDays: 7
    });

    const result = await provider.getForecast({
      location: { latitude: 30.6586, longitude: 104.0648 },
      startDate: '2026-09-01',
      endDate: '2026-09-02'
    });

    assert.ok(requestedUrl.includes('location=104.06%2C30.66') || requestedUrl.includes('location=104.06,30.66'));
    assert.ok(requestedUrl.includes('/v7/weather/7d'));

    // Date range filter applied
    assert.equal(result.daily.length, 2);
    assert.equal(result.daily[0].date, '2026-09-01');
    assert.equal(result.daily[0].weatherType, 'forecast');
    assert.equal(result.daily[0].condition, '多云转晴');
    assert.equal(result.daily[0].tempMinC, 20);
    assert.equal(result.daily[0].tempMaxC, 29);
    assert.equal(result.daily[0].precipitationMm, 0);
    assert.equal(result.daily[0].windScale, '1-2级');
    assert.equal(result.daily[0].sourceName, '和风天气');

    assert.equal(result.daily[1].date, '2026-09-02');
    assert.equal(result.daily[1].condition, '小雨转中雨');
    assert.equal(result.daily[1].precipitationMm, 8.5);

    // Full coverage reported
    assert.deepEqual(result.coverage, {
      minDate: '2026-09-01',
      maxDate: '2026-09-03'
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('QWeatherProvider: maps 401/403 authentication failures', async () => {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async () => ({
    ok: false,
    status: 401,
    json: async () => ({ code: '401' })
  })) as any;

  try {
    const provider = new QWeatherProvider({ apiKey: MOCK_API_KEY });
    await assert.rejects(
      () => provider.getForecast({
        location: { latitude: 30.65, longitude: 104.06 },
        startDate: '2026-09-01',
        endDate: '2026-09-03'
      }),
      (err: any) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'UNAUTHORIZED');
        assert.equal(err.statusCode, 502);
        assert.ok(!err.message.includes(MOCK_API_KEY));
        return true;
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('QWeatherProvider: maps 429 quota and rate limit errors', async () => {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async () => ({
    ok: true,
    status: 200,
    json: async () => ({ code: '429', msg: 'rate limited' })
  })) as any;

  try {
    const provider = new QWeatherProvider({ apiKey: MOCK_API_KEY });
    await assert.rejects(
      () => provider.getForecast({
        location: { latitude: 30.65, longitude: 104.06 },
        startDate: '2026-09-01',
        endDate: '2026-09-03'
      }),
      (err: any) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'PROVIDER_QUOTA_EXCEEDED');
        assert.equal(err.statusCode, 429);
        return true;
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('QWeatherProvider: maps 404 / 204 location not found', async () => {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async () => ({
    ok: true,
    status: 200,
    json: async () => ({ code: '204', daily: [] })
  })) as any;

  try {
    const provider = new QWeatherProvider({ apiKey: MOCK_API_KEY });
    await assert.rejects(
      () => provider.getForecast({
        location: { latitude: 0, longitude: 0 },
        startDate: '2026-09-01',
        endDate: '2026-09-03'
      }),
      (err: any) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'CITY_NOT_FOUND');
        assert.equal(err.statusCode, 404);
        return true;
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('QWeatherProvider: maps network error / timeout safely to WEATHER_UNAVAILABLE', async () => {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async () => {
    throw new TypeError('Failed to fetch');
  }) as any;

  try {
    const provider = new QWeatherProvider({ apiKey: MOCK_API_KEY });
    await assert.rejects(
      () => provider.getForecast({
        location: { latitude: 30.65, longitude: 104.06 },
        startDate: '2026-09-01',
        endDate: '2026-09-03'
      }),
      (err: any) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'WEATHER_UNAVAILABLE');
        assert.equal(err.statusCode, 503);
        return true;
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

