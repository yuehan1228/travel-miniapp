import assert from 'node:assert/strict';
import test from 'node:test';
import type { WeatherInfo } from '@travel-miniapp/schemas';
import {
  evaluateWeatherConstraints,
  DEFAULT_WEATHER_RULES_CONFIG
} from '../src/modules/weather/weather.rules.js';
import { StubWeatherProvider } from '../src/providers/weather/weather-provider.js';

function createSampleWeather(overrides?: Partial<WeatherInfo>): WeatherInfo {
  return {
    date: '2026-09-01',
    weatherType: 'forecast',
    condition: '晴',
    tempMinC: 20,
    tempMaxC: 28,
    precipitationMm: 0,
    windScale: '2级',
    airQuality: '优',
    sourceName: 'StubWeatherProvider',
    sourceUpdatedAt: new Date().toISOString(),
    confidenceNote: null,
    ...overrides
  };
}

test('StubWeatherProvider: generates stub data across date range', async () => {
  const provider = new StubWeatherProvider();
  const res = await provider.getForecast({
    location: { latitude: 30.65, longitude: 104.06 },
    startDate: '2026-09-01',
    endDate: '2026-09-03'
  });

  assert.equal(res.daily.length, 3);
  assert.equal(res.daily[0].date, '2026-09-01');
  assert.equal(res.daily[1].date, '2026-09-02');
  assert.equal(res.daily[2].date, '2026-09-03');
  assert.equal(res.daily[0].weatherType, 'forecast');
  assert.equal(res.daily[0].sourceName, 'StubWeatherProvider');
  assert.deepEqual(res.location, { latitude: 30.65, longitude: 104.06 });
});

test('StubWeatherProvider: returns injected custom daily data', async () => {
  const customDaily: WeatherInfo[] = [
    createSampleWeather({ date: '2026-10-01', condition: '小雨', precipitationMm: 5 })
  ];
  const provider = new StubWeatherProvider(customDaily, { minDate: '2026-10-01', maxDate: '2026-10-01' });
  const res = await provider.getForecast({
    location: { latitude: 31.23, longitude: 121.47 },
    startDate: '2026-10-01',
    endDate: '2026-10-01'
  });

  assert.equal(res.daily.length, 1);
  assert.equal(res.daily[0].condition, '小雨');
  assert.equal(res.daily[0].precipitationMm, 5);
});

test('weather rules: rain and precipitation trigger indoor recommendations', () => {
  // Condition keyword match
  const rainWeather = createSampleWeather({ condition: '雷阵雨', precipitationMm: 0 });
  const eval1 = evaluateWeatherConstraints(rainWeather);
  assert.ok(eval1.tags.includes('rain'));
  assert.equal(eval1.indoorRecommended, true);
  assert.ok(eval1.promptGuidance?.includes('优先安排室内景点'));

  // Precipitation mm match
  const rainMmWeather = createSampleWeather({ condition: '阴', precipitationMm: 12 });
  const eval2 = evaluateWeatherConstraints(rainMmWeather);
  assert.ok(eval2.tags.includes('rain'));
  assert.equal(eval2.indoorRecommended, true);
});

test('weather rules: high temp triggers midday outdoor avoidance', () => {
  const hotWeather = createSampleWeather({ tempMaxC: 37 });
  const res = evaluateWeatherConstraints(hotWeather);

  assert.ok(res.tags.includes('high_temp'));
  assert.equal(res.avoidMiddayOutdoor, true);
  assert.ok(res.advice.some((a) => a.includes('11:30~15:00')));
  assert.ok(res.promptGuidance?.includes('正午高温时段(11:30-15:00)安排室内餐饮或休息'));
});

test('weather rules: low temp and strong wind triggers appropriate advice', () => {
  const coldAndWindy = createSampleWeather({
    tempMinC: -5,
    windScale: '6-7级'
  });
  const res = evaluateWeatherConstraints(coldAndWindy);

  assert.ok(res.tags.includes('low_temp'));
  assert.ok(res.tags.includes('strong_wind'));
  assert.ok(res.advice.some((a) => a.includes('防寒保暖')));
  assert.ok(res.advice.some((a) => a.includes('风力较大')));
});

test('weather rules: poor air quality triggers indoor recommendation', () => {
  const smogWeather = createSampleWeather({ airQuality: '重度污染' });
  const res = evaluateWeatherConstraints(smogWeather);

  assert.ok(res.tags.includes('bad_air'));
  assert.equal(res.indoorRecommended, true);
  assert.ok(res.advice.some((a) => a.includes('口罩')));
});

test('weather rules: mild weather yields clean evaluation', () => {
  const mildWeather = createSampleWeather({
    condition: '多云',
    tempMinC: 18,
    tempMaxC: 26,
    precipitationMm: 0,
    windScale: '2级',
    airQuality: '良'
  });
  const res = evaluateWeatherConstraints(mildWeather);

  assert.equal(res.tags.length, 0);
  assert.equal(res.indoorRecommended, false);
  assert.equal(res.avoidMiddayOutdoor, false);
  assert.equal(res.promptGuidance, null);
});

test('weather rules: unavailable weather returns seasonal fallback', () => {
  const unavailable = createSampleWeather({
    weatherType: 'unavailable',
    tempMinC: null,
    tempMaxC: null,
    precipitationMm: null,
    windScale: null,
    airQuality: null
  });
  const res = evaluateWeatherConstraints(unavailable);

  assert.equal(res.tags.length, 0);
  assert.equal(res.indoorRecommended, false);
  assert.equal(res.avoidMiddayOutdoor, false);
  assert.ok(res.advice[0].includes('常规衣物'));
});

