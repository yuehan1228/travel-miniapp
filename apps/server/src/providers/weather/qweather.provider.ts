import type { WeatherInfo } from '@travel-miniapp/schemas';
import { AppError } from '../../errors.js';
import { ProviderError } from '../provider-error.js';
import { parseRetryAfterHeader, withRetry, type RetryOptions } from '../retry.js';
import type {
  WeatherForecastInput,
  WeatherProvider,
  WeatherResult
} from './weather-provider.js';
import type { QWeatherDailyItem, QWeatherDailyResponse } from './qweather.schemas.js';

export interface QWeatherProviderConfig {
  apiKey: string;
  apiHost?: string;
  forecastDays?: number;
  timeoutMs?: number;
  retryOptions?: RetryOptions;
}

function normalizeApiHost(host?: string, defaultHost = 'https://devapi.qweather.com'): string {
  if (!host || !host.trim()) return defaultHost;
  const trimmed = host.trim();
  const withProtocol = trimmed.startsWith('http://') || trimmed.startsWith('https://')
    ? trimmed
    : `https://${trimmed}`;
  return withProtocol.replace(/\/$/, '');
}

export class QWeatherProvider implements WeatherProvider {
  private readonly apiHost: string;

  constructor(private readonly config: QWeatherProviderConfig) {
    if (!config.apiKey) {
      throw new Error('Missing QWeather apiKey');
    }
    this.apiHost = normalizeApiHost(config.apiHost);
  }

  async getForecast(input: WeatherForecastInput): Promise<WeatherResult> {
    const { location, startDate, endDate } = input;
    const days = this.config.forecastDays ?? 7;
    
    // QWeather accepts longitude,latitude with up to 2 decimals
    const locationParam = `${location.longitude.toFixed(2)},${location.latitude.toFixed(2)}`;
    const url = new URL(`/v7/weather/${days}d`, this.apiHost);
    url.searchParams.set('location', locationParam);
    url.searchParams.set('key', this.config.apiKey);

    const rawData = await withRetry(async () => {
      let response: Response;

      try {
        response = await fetch(url.toString(), {
          method: 'GET',
          headers: {
            'Accept': 'application/json',
            'X-QW-Api-Key': this.config.apiKey
          },
          signal: AbortSignal.timeout(this.config.timeoutMs ?? 5_000)
        });
      } catch (err: unknown) {
        if (err instanceof AppError) {
          throw err;
        }
        throw new ProviderError({
          provider: 'qweather',
          code: 'WEATHER_UNAVAILABLE',
          statusCode: 503,
          message: 'Weather service unavailable',
          retryable: true,
          cause: err
        });
      }

      if (!response.ok) {
        const retryAfterMs = parseRetryAfterHeader(response.headers?.get('Retry-After'));
        if (response.status === 401 || response.status === 403) {
          throw new ProviderError({
            provider: 'qweather',
            code: 'UNAUTHORIZED',
            statusCode: 502,
            message: 'Weather provider authentication failed',
            retryable: false
          });
        }
        if (response.status === 429) {
          throw new ProviderError({
            provider: 'qweather',
            code: 'PROVIDER_QUOTA_EXCEEDED',
            statusCode: 429,
            message: 'Weather provider rate limit exceeded',
            retryable: true,
            retryAfterMs
          });
        }
        if (response.status === 400) {
          throw new ProviderError({
            provider: 'qweather',
            code: 'VALIDATION_ERROR',
            statusCode: 400,
            message: 'Invalid request parameters for weather provider',
            retryable: false
          });
        }
        throw new ProviderError({
          provider: 'qweather',
          code: 'WEATHER_UNAVAILABLE',
          statusCode: 503,
          message: `Weather provider HTTP error: ${response.status}`,
          retryable: true
        });
      }

      const json = (await response.json()) as QWeatherDailyResponse;
      if (json.code !== '200') {
        this.handleQWeatherErrorCode(json.code);
      }
      return json;
    }, this.config.retryOptions);

    if (!rawData.daily || !Array.isArray(rawData.daily) || rawData.daily.length === 0) {
      throw new ProviderError({
        provider: 'qweather',
        code: 'CITY_NOT_FOUND',
        statusCode: 404,
        message: 'No weather forecast data returned for location',
        retryable: false
      });
    }

    const sourceUpdatedAt = rawData.updateTime
      ? new Date(rawData.updateTime).toISOString()
      : new Date().toISOString();

    const allDaily: WeatherInfo[] = rawData.daily.map((item: QWeatherDailyItem): WeatherInfo => {
      const minTemp = Number(item.tempMin);
      const maxTemp = Number(item.tempMax);
      const precip = item.precip ? Number(item.precip) : 0;
      const windScale = item.windScaleDay ? `${item.windScaleDay}级` : null;
      const condition = item.textNight && item.textNight !== item.textDay
        ? `${item.textDay}转${item.textNight}`
        : item.textDay;

      return {
        date: item.fxDate,
        weatherType: 'forecast',
        condition: condition || '晴',
        tempMinC: isNaN(minTemp) ? null : minTemp,
        tempMaxC: isNaN(maxTemp) ? null : maxTemp,
        precipitationMm: isNaN(precip) ? 0 : precip,
        windScale,
        airQuality: null,
        sourceName: '和风天气',
        sourceUpdatedAt,
        confidenceNote: '官方多日天气预报'
      };
    });

    const minDate = allDaily[0].date;
    const maxDate = allDaily[allDaily.length - 1].date;

    // Filter to requested date range if applicable
    const filteredDaily = allDaily.filter(
      (item) => item.date >= startDate && item.date <= endDate
    );

    return {
      location,
      daily: filteredDaily,
      coverage: { minDate, maxDate }
    };
  }

  private handleQWeatherErrorCode(code: string): never {
    switch (code) {
      case '400':
        throw new ProviderError({
          provider: 'qweather',
          code: 'VALIDATION_ERROR',
          statusCode: 400,
          message: 'Invalid request parameters for weather provider',
          retryable: false
        });
      case '401':
      case '403':
        throw new ProviderError({
          provider: 'qweather',
          code: 'UNAUTHORIZED',
          statusCode: 502,
          message: 'Weather provider authentication failed',
          retryable: false
        });
      case '402':
      case '429':
        throw new ProviderError({
          provider: 'qweather',
          code: 'PROVIDER_QUOTA_EXCEEDED',
          statusCode: 429,
          message: 'Weather provider quota exceeded or rate limited',
          retryable: true
        });
      case '204':
      case '404':
        throw new ProviderError({
          provider: 'qweather',
          code: 'CITY_NOT_FOUND',
          statusCode: 404,
          message: 'Weather data not found for requested location',
          retryable: false
        });
      default:
        throw new ProviderError({
          provider: 'qweather',
          code: 'WEATHER_UNAVAILABLE',
          statusCode: 503,
          message: `Weather provider error [${code}]`,
          retryable: true
        });
    }
  }
}
