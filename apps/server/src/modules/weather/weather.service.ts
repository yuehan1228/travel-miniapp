import type { GeoPoint, WeatherInfo, GetWeatherQuery } from '@travel-miniapp/schemas';
import { AppError } from '../../errors.js';
import type { WeatherProvider } from '../../providers/weather/weather-provider.js';
import type { WeatherRepository } from './weather.repository.js';
import type { NewWeatherCacheRecord } from '../../db/schema/weather.js';
import {
  evaluateWeatherConstraints,
  type WeatherConstraintEvaluation,
  type WeatherRulesConfig
} from './weather.rules.js';

export interface WeatherServiceOptions {
  providerName?: string;
  forecastTtlMinutes?: number;
  climateTtlMinutes?: number;
  unavailableTtlMinutes?: number;
}

export interface GetWeatherInput {
  location: GeoPoint;
  startDate: string;
  endDate: string;
  locationKey?: string;
  forceRefresh?: boolean;
}

export interface WeatherPlanContext {
  daily: WeatherInfo[];
  evaluations: WeatherConstraintEvaluation[];
  summaryNotices: string[];
}

export const COMMON_CITY_COORDINATES: Record<string, GeoPoint> = {
  '北京': { latitude: 39.9042, longitude: 116.4074 },
  '北京市': { latitude: 39.9042, longitude: 116.4074 },
  '上海': { latitude: 31.2304, longitude: 121.4737 },
  '上海市': { latitude: 31.2304, longitude: 121.4737 },
  '成都': { latitude: 30.5728, longitude: 104.0668 },
  '成都市': { latitude: 30.5728, longitude: 104.0668 },
  '广州': { latitude: 23.1291, longitude: 113.2644 },
  '广州市': { latitude: 23.1291, longitude: 113.2644 },
  '深圳': { latitude: 22.5431, longitude: 114.0579 },
  '深圳市': { latitude: 22.5431, longitude: 114.0579 },
  '杭州': { latitude: 30.2741, longitude: 120.1551 },
  '杭州市': { latitude: 30.2741, longitude: 120.1551 },
  '南京': { latitude: 32.0603, longitude: 118.7969 },
  '南京市': { latitude: 32.0603, longitude: 118.7969 },
  '西安': { latitude: 34.3416, longitude: 108.9398 },
  '西安市': { latitude: 34.3416, longitude: 108.9398 },
  '重庆': { latitude: 29.5630, longitude: 106.5516 },
  '重庆市': { latitude: 29.5630, longitude: 106.5516 },
  '武汉': { latitude: 30.5928, longitude: 114.3055 },
  '武汉市': { latitude: 30.5928, longitude: 114.3055 },
  '厦门': { latitude: 24.4798, longitude: 118.0894 },
  '厦门市': { latitude: 24.4798, longitude: 118.0894 },
  '三亚': { latitude: 18.2528, longitude: 109.5119 },
  '三亚市': { latitude: 18.2528, longitude: 109.5119 },
  '青岛': { latitude: 36.0671, longitude: 120.3826 },
  '青岛市': { latitude: 36.0671, longitude: 120.3826 },
  '昆明': { latitude: 25.0406, longitude: 102.7123 },
  '昆明市': { latitude: 25.0406, longitude: 102.7123 },
  '丽江': { latitude: 26.8721, longitude: 100.2297 },
  '丽江市': { latitude: 26.8721, longitude: 100.2297 },
  '大理': { latitude: 25.5900, longitude: 100.2297 },
  '大理市': { latitude: 25.5900, longitude: 100.2297 },
  '苏州': { latitude: 31.2989, longitude: 120.5853 },
  '苏州市': { latitude: 31.2989, longitude: 120.5853 }
};

export function formatLocationKey(location: GeoPoint): string {
  // 保持精度为两位小数，经度在前与和风及高德标准保持一致
  return `${location.longitude.toFixed(2)},${location.latitude.toFixed(2)}`;
}

export function resolveDestinationLocation(destination: string): {
  location: GeoPoint;
  locationKey: string;
  destinationName: string;
} {
  const trimmed = destination.trim();
  if (!trimmed) {
    throw new AppError('VALIDATION_ERROR', 400, 'Destination cannot be empty');
  }

  // 1. 尝试解析经纬度格式："104.06,30.65" 或 "104.0648,30.6586"
  const coordParts = trimmed.split(/[,，]/).map((s) => Number(s.trim()));
  if (coordParts.length === 2 && !isNaN(coordParts[0]) && !isNaN(coordParts[1])) {
    let [p1, p2] = coordParts;
    let longitude = p1;
    let latitude = p2;
    if (Math.abs(p1) <= 90 && Math.abs(p2) > 90) {
      latitude = p1;
      longitude = p2;
    }
    if (latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180) {
      const location: GeoPoint = { latitude, longitude };
      return {
        location,
        locationKey: formatLocationKey(location),
        destinationName: trimmed
      };
    }
  }

  // 2. 匹配内置常用城市
  for (const [cityName, coord] of Object.entries(COMMON_CITY_COORDINATES)) {
    if (trimmed.includes(cityName) || cityName.includes(trimmed)) {
      return {
        location: coord,
        locationKey: formatLocationKey(coord),
        destinationName: cityName
      };
    }
  }

  // 3. 基础兜底（在 TASK-018 MapProvider 之前）
  const fallback = COMMON_CITY_COORDINATES['成都'];
  return {
    location: fallback,
    locationKey: formatLocationKey(fallback),
    destinationName: trimmed
  };
}

export function generateDateRange(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  const current = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);

  if (isNaN(current.getTime()) || isNaN(end.getTime()) || current > end) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid startDate or endDate');
  }

  while (current <= end) {
    dates.push(current.toISOString().slice(0, 10));
    current.setUTCDate(current.getUTCDate() + 1);
  }

  return dates;
}

export class WeatherService {
  private readonly providerName: string;
  private readonly forecastTtlMinutes: number;
  private readonly climateTtlMinutes: number;
  private readonly unavailableTtlMinutes: number;

  constructor(
    private readonly weatherProvider: WeatherProvider,
    private readonly weatherRepo: WeatherRepository,
    options: WeatherServiceOptions = {}
  ) {
    this.providerName = options.providerName ?? 'qweather';
    this.forecastTtlMinutes = options.forecastTtlMinutes ?? 60; // 预报缓存 1 小时
    this.climateTtlMinutes = options.climateTtlMinutes ?? 1440; // 气候常年值缓存 24 小时
    this.unavailableTtlMinutes = options.unavailableTtlMinutes ?? 360; // 无数据缓存 6 小时
  }

  async getWeather(input: GetWeatherInput): Promise<WeatherInfo[]> {
    const { location, startDate, endDate, forceRefresh = false } = input;
    const locationKey = input.locationKey ?? formatLocationKey(location);
    const dateList = generateDateRange(startDate, endDate);
    const now = new Date();

    const resultMap = new Map<string, WeatherInfo>();
    const missingDates: string[] = [];

    // 1. 检查有效缓存 (Cache-Aside)
    if (!forceRefresh) {
      const cachedRecords = await this.weatherRepo.findFreshCache(
        this.providerName,
        locationKey,
        dateList,
        now
      );

      for (const record of cachedRecords) {
        if (record.weatherType === 'forecast' || !resultMap.has(record.weatherDate)) {
          resultMap.set(record.weatherDate, record.payload);
        }
      }
    }

    for (const date of dateList) {
      if (!resultMap.has(date)) {
        missingDates.push(date);
      }
    }

    // 2. 如果所有日期均命中有效缓存，直接返回，不调用 Provider
    if (missingDates.length === 0) {
      return dateList.map((date) => resultMap.get(date)!);
    }

    // 3. 处理未命中缓存的日期：尝试从 Provider 查询真实天气预报
    const missingStart = missingDates[0];
    const missingEnd = missingDates[missingDates.length - 1];

    let providerDailyMap = new Map<string, WeatherInfo>();

    try {
      const providerResult = await this.weatherProvider.getForecast({
        location,
        startDate: missingStart,
        endDate: missingEnd
      });

      if (providerResult && Array.isArray(providerResult.daily)) {
        for (const item of providerResult.daily) {
          if (item.weatherType === 'forecast') {
            providerDailyMap.set(item.date, item);
          }
        }
      }
    } catch (err: unknown) {
      // 若 Provider 明确为不可恢复业务错误（如校验错误、城市找不到），则抛出
      if (err instanceof AppError && err.statusCode < 500 && err.code !== 'PROVIDER_QUOTA_EXCEEDED') {
        throw err;
      }
      // 其他上游异常（超时、503、配额超限）允许进入 stale 缓存 / 气候 / 不可用降级流程
    }

    // 若 provider 未能获取到数据，尝试寻找已过期的 stale 缓存作为降级
    const staleCacheMap = new Map<string, WeatherInfo>();
    const unfulfilledDates = missingDates.filter((d) => !providerDailyMap.has(d));
    if (unfulfilledDates.length > 0) {
      const staleRecords = await this.weatherRepo.findStaleCache(this.providerName, locationKey, unfulfilledDates);
      for (const r of staleRecords) {
        staleCacheMap.set(r.weatherDate, {
          ...r.payload,
          confidenceNote: (r.payload.confidenceNote || '') + ' (历史缓存，可能已过期)'
        });
      }
    }

    // 4. 针对缺失的每一天，判断是使用 forecast、stale 缓存、climate_reference 还是 unavailable
    const newCacheRecords: NewWeatherCacheRecord[] = [];

    for (const date of missingDates) {
      const forecastItem = providerDailyMap.get(date);
      const staleItem = staleCacheMap.get(date);

      if (forecastItem) {
        // 在预报覆盖范围内
        resultMap.set(date, forecastItem);
        newCacheRecords.push({
          provider: this.providerName,
          locationKey,
          weatherDate: date,
          weatherType: 'forecast',
          payload: forecastItem,
          sourceUpdatedAt: new Date(forecastItem.sourceUpdatedAt ?? now),
          fetchedAt: now,
          expiresAt: new Date(now.getTime() + this.forecastTtlMinutes * 60 * 1000)
        });
      } else if (staleItem) {
        // 降级使用过期缓存
        resultMap.set(date, staleItem);
      } else {
        // 超出预报范围（远期）或无历史缓存，查询气候常年值
        const month = new Date(`${date}T00:00:00Z`).getUTCMonth() + 1;
        const climateNormal = await this.weatherRepo.findClimateNormal(locationKey, month);

        if (climateNormal) {
          const payload = climateNormal.payload;
          const climateInfo: WeatherInfo = {
            date,
            weatherType: 'climate_reference',
            condition: payload.condition || '常年气候参考',
            tempMinC: payload.tempMinC ?? null,
            tempMaxC: payload.tempMaxC ?? null,
            precipitationMm: payload.precipitationMm ?? null,
            windScale: payload.windScale ?? null,
            airQuality: payload.airQuality ?? null,
            sourceName: climateNormal.sourceName,
            sourceUpdatedAt: climateNormal.importedAt.toISOString(),
            confidenceNote: `基于历史常年值参考 (${climateNormal.referencePeriod}, 版本: ${climateNormal.version})`
          };

          resultMap.set(date, climateInfo);
          newCacheRecords.push({
            provider: this.providerName,
            locationKey,
            weatherDate: date,
            weatherType: 'climate_reference',
            payload: climateInfo,
            sourceUpdatedAt: climateNormal.importedAt,
            fetchedAt: now,
            expiresAt: new Date(now.getTime() + this.climateTtlMinutes * 60 * 1000)
          });
        } else {
          // 既无预报又无气候常年值，返回 unavailable，绝不虚构数字
          const unavailableInfo: WeatherInfo = {
            date,
            weatherType: 'unavailable',
            condition: '暂无预报或气候数据',
            tempMinC: null,
            tempMaxC: null,
            precipitationMm: null,
            windScale: null,
            airQuality: null,
            sourceName: '系统',
            sourceUpdatedAt: now.toISOString(),
            confidenceNote: '远期出行建议临近出发前 3-7 天查看最新实时天气预报'
          };

          resultMap.set(date, unavailableInfo);
          newCacheRecords.push({
            provider: this.providerName,
            locationKey,
            weatherDate: date,
            weatherType: 'unavailable',
            payload: unavailableInfo,
            sourceUpdatedAt: now,
            fetchedAt: now,
            expiresAt: new Date(now.getTime() + this.unavailableTtlMinutes * 60 * 1000)
          });
        }
      }
    }

    // 5. 写入缓存
    if (newCacheRecords.length > 0) {
      await this.weatherRepo.upsertWeatherCache(newCacheRecords);
    }

    return dateList.map((date) => resultMap.get(date)!);
  }

  async getWeatherByDestination(query: GetWeatherQuery): Promise<WeatherInfo[]> {
    const { location, locationKey } = resolveDestinationLocation(query.destination);
    return this.getWeather({
      location,
      locationKey,
      startDate: query.startDate,
      endDate: query.endDate
    });
  }

  async getWeatherPlanContext(
    input: GetWeatherInput,
    rulesConfig?: Partial<WeatherRulesConfig>
  ): Promise<WeatherPlanContext> {
    const daily = await this.getWeather(input);
    const evaluations = daily.map((w) => evaluateWeatherConstraints(w, rulesConfig));
    const summaryNotices: string[] = [];

    for (const ev of evaluations) {
      if (ev.promptGuidance) {
        summaryNotices.push(ev.promptGuidance);
      }
    }

    return {
      daily,
      evaluations,
      summaryNotices
    };
  }
}
