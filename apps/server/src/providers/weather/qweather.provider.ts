import type { GeoPoint, WeatherInfo } from '@travel-miniapp/schemas';
import { AppError } from '../../errors.js';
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
}

export class QWeatherProvider implements WeatherProvider {
  constructor(private readonly config: QWeatherProviderConfig) {
    if (!config.apiKey) {
      throw new Error('Missing QWeather apiKey');
    }
  }

  async getForecast(input: WeatherForecastInput): Promise<WeatherResult> {
    const { location, startDate, endDate } = input;
    const days = this.config.forecastDays ?? 7;
    const apiHost = (this.config.apiHost ?? 'https://devapi.qweather.com').replace(/\/$/, '');
    
    // QWeather accepts longitude,latitude with up to 2 decimals
    const locationParam = `${location.longitude.toFixed(2)},${location.latitude.toFixed(2)}`;
    const url = new URL(`/v7/weather/${days}d`, apiHost);
    url.searchParams.set('location', locationParam);
    url.searchParams.set('key', this.config.apiKey);

    let rawData: QWeatherDailyResponse;

    try {
      const response = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          'Accept': 'application/json',
          'X-QW-Api-Key': this.config.apiKey
        },
        signal: AbortSignal.timeout(this.config.timeoutMs ?? 5_000)
      });

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new AppError('UNAUTHORIZED', 502, 'Weather provider authentication failed');
        }
        if (response.status === 429) {
          throw new AppError('PROVIDER_QUOTA_EXCEEDED', 429, 'Weather provider rate limit exceeded');
        }
        throw new AppError('WEATHER_UNAVAILABLE', 503, `Weather provider HTTP error: ${response.status}`);
      }

      rawData = (await response.json()) as QWeatherDailyResponse;
    } catch (err: unknown) {
      if (err instanceof AppError) {
        throw err;
      }
      throw new AppError('WEATHER_UNAVAILABLE', 503, 'Weather service unavailable');
    }

    if (rawData.code !== '200') {
      this.handleQWeatherErrorCode(rawData.code);
    }

    if (!rawData.daily || !Array.isArray(rawData.daily) || rawData.daily.length === 0) {
      throw new AppError('CITY_NOT_FOUND', 404, 'No weather forecast data returned for location');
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
        throw new AppError('VALIDATION_ERROR', 400, 'Invalid request parameters for weather provider');
      case '401':
      case '403':
        throw new AppError('UNAUTHORIZED', 502, 'Weather provider authentication failed');
      case '402':
      case '429':
        throw new AppError('PROVIDER_QUOTA_EXCEEDED', 429, 'Weather provider quota exceeded or rate limited');
      case '204':
      case '404':
        throw new AppError('CITY_NOT_FOUND', 404, 'Weather data not found for requested location');
      default:
        throw new AppError('WEATHER_UNAVAILABLE', 503, `Weather provider error [${code}]`);
    }
  }
}

