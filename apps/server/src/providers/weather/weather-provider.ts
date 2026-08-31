import type { GeoPoint, WeatherInfo } from '@travel-miniapp/schemas';

export interface WeatherCoverage {
  minDate: string;
  maxDate: string;
}

export interface WeatherForecastInput {
  location: GeoPoint;
  startDate: string;
  endDate: string;
}

export interface WeatherResult {
  location: GeoPoint;
  daily: WeatherInfo[];
  coverage?: WeatherCoverage;
}

export interface WeatherProvider {
  getForecast(input: WeatherForecastInput): Promise<WeatherResult>;
}

export class StubWeatherProvider implements WeatherProvider {
  constructor(
    private readonly defaultDaily: WeatherInfo[] = [],
    private readonly coverage?: WeatherCoverage
  ) {}

  async getForecast(input: WeatherForecastInput): Promise<WeatherResult> {
    if (this.defaultDaily.length > 0) {
      return {
        location: input.location,
        daily: this.defaultDaily,
        coverage: this.coverage
      };
    }

    // Generate basic stub data matching the requested date range
    const start = new Date(`${input.startDate}T00:00:00Z`);
    const end = new Date(`${input.endDate}T00:00:00Z`);
    const daily: WeatherInfo[] = [];

    const current = new Date(start);
    while (current <= end) {
      const dateStr = current.toISOString().slice(0, 10);
      daily.push({
        date: dateStr,
        weatherType: 'forecast',
        condition: '晴',
        tempMinC: 18,
        tempMaxC: 28,
        precipitationMm: 0,
        windScale: '1-2级',
        airQuality: '优',
        sourceName: 'StubWeatherProvider',
        sourceUpdatedAt: new Date().toISOString(),
        confidenceNote: '桩测试天气数据'
      });
      current.setUTCDate(current.getUTCDate() + 1);
    }

    return {
      location: input.location,
      daily,
      coverage: this.coverage ?? { minDate: input.startDate, maxDate: input.endDate }
    };
  }
}

