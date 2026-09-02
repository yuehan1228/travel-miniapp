import type {
  Destination,
  GeoPoint,
  Poi,
  PoiCategory,
  PoiSearchInput
} from '@travel-miniapp/schemas';
import { AppError } from '../../errors.js';
import { ProviderError } from '../provider-error.js';
import { parseRetryAfterHeader, withRetry, type RetryOptions } from '../retry.js';
import type { MapProvider } from './map-provider.js';
import type {
  AMapGeocodeResponse,
  AMapPlaceResponse,
  AMapPoiItem
} from './amap.schemas.js';
import {
  getAmapTypesForCategory,
  mapAmapTypeCodeToCategory
} from './amap.categories.js';

export interface AMapProviderConfig {
  apiKey: string;
  apiHost?: string;
  timeoutMs?: number;
  retryOptions?: RetryOptions;
}

export function parseAmapLocation(locationStr?: string): GeoPoint {
  if (!locationStr || typeof locationStr !== 'string') {
    throw new AppError('VALIDATION_ERROR', 400, 'Missing location coordinate string');
  }
  const parts = locationStr.split(',');
  if (parts.length !== 2) {
    throw new AppError('VALIDATION_ERROR', 400, `Invalid location format: ${locationStr}`);
  }
  const longitude = Number(parts[0].trim());
  const latitude = Number(parts[1].trim());
  if (
    isNaN(latitude) ||
    isNaN(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      `Invalid location coordinate values: ${locationStr}`
    );
  }
  return { latitude, longitude };
}

function safeString(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  return '';
}

function safeRating(bizExt: unknown): number | null {
  if (!bizExt || typeof bizExt !== 'object' || Array.isArray(bizExt)) return null;
  const ratingVal = (bizExt as Record<string, unknown>).rating;
  if (typeof ratingVal === 'string' && ratingVal.trim() !== '') {
    const num = parseFloat(ratingVal);
    if (!isNaN(num) && num >= 0 && num <= 5) return num;
  }
  return null;
}

function safeBusinessHours(bizExt: unknown): string | null {
  if (!bizExt || typeof bizExt !== 'object' || Array.isArray(bizExt)) return null;
  const openTime = (bizExt as Record<string, unknown>).open_time;
  if (typeof openTime === 'string' && openTime.trim() !== '') return openTime.trim();
  return null;
}

function safePhotos(photos: unknown): string[] {
  if (!Array.isArray(photos)) return [];
  const res: string[] = [];
  for (const p of photos) {
    if (p && typeof p === 'object' && typeof p.url === 'string' && p.url.trim() !== '') {
      res.push(p.url.trim());
    }
  }
  return res;
}

function safeTags(type?: string): string[] {
  if (!type || typeof type !== 'string') return [];
  return type.split(';').map((t) => t.trim()).filter(Boolean);
}

function normalizeApiHost(host?: string, defaultHost = 'https://restapi.amap.com'): string {
  if (!host || !host.trim()) return defaultHost;
  const trimmed = host.trim();
  const withProtocol = trimmed.startsWith('http://') || trimmed.startsWith('https://')
    ? trimmed
    : `https://${trimmed}`;
  return withProtocol.replace(/\/$/, '');
}

export class AMapProvider implements MapProvider {
  private readonly apiHost: string;
  private readonly timeoutMs: number;

  constructor(private readonly config: AMapProviderConfig) {
    if (!config.apiKey) {
      throw new Error('Missing AMap apiKey');
    }
    this.apiHost = normalizeApiHost(config.apiHost);
    this.timeoutMs = config.timeoutMs ?? 5_000;
  }

  async normalizeDestination(input: string): Promise<Destination> {
    const trimmed = input.trim();
    if (!trimmed) {
      throw new AppError('VALIDATION_ERROR', 400, 'Destination cannot be empty');
    }

    const url = new URL('/v3/geocode/geo', this.apiHost);
    url.searchParams.set('address', trimmed);
    url.searchParams.set('key', this.config.apiKey);

    const rawData = await this.fetchJson<AMapGeocodeResponse>(url.toString());

    if (!rawData.geocodes || rawData.geocodes.length === 0) {
      throw new AppError('CITY_NOT_FOUND', 404, `Destination not found: ${trimmed}`);
    }

    const item = rawData.geocodes[0];
    const adcode = safeString(item.adcode);
    const cityCode = typeof item.citycode === 'string' && item.citycode ? item.citycode : adcode;
    const name = safeString(item.formatted_address) || safeString(item.city) || trimmed;
    const location = parseAmapLocation(item.location);

    return {
      name,
      adcode: adcode || '000000',
      cityCode: cityCode || '000',
      location
    };
  }

  async searchPois(input: PoiSearchInput): Promise<Poi[]> {
    const page = Math.max(1, Math.min(100, input.page ?? 1));
    const pageSize = Math.max(1, Math.min(25, input.pageSize ?? 20));

    const url = new URL('/v3/place/text', this.apiHost);
    url.searchParams.set('key', this.config.apiKey);
    url.searchParams.set('page', String(page));
    url.searchParams.set('offset', String(pageSize));
    url.searchParams.set('extensions', 'all');

    const trimmedKeyword = input.keyword?.trim();
    if (trimmedKeyword) {
      url.searchParams.set('keywords', trimmedKeyword);
    }

    if (input.adcode && input.adcode !== '000000') {
      url.searchParams.set('city', input.adcode);
      url.searchParams.set('citylimit', 'true');
    } else if (input.destination) {
      url.searchParams.set('city', input.destination);
      url.searchParams.set('citylimit', 'true');
    }

    const types = getAmapTypesForCategory(input.category);
    if (types) {
      url.searchParams.set('types', types);
    } else if (!trimmedKeyword) {
      // 高德 /v3/place/text 要求 keywords 和 types 至少提供其一
      // 若调用方既未指定 keyword 也未指定有效分类，默认注入旅游常用综合分类
      url.searchParams.set('types', '110000|110100|110200|190000|050000|060000|080000');
    }

    const rawData = await this.fetchJson<AMapPlaceResponse>(url.toString());

    if (!rawData.pois || !Array.isArray(rawData.pois)) {
      return [];
    }

    const nowIso = new Date().toISOString();
    return rawData.pois.map((poiItem) => this.standardizePoi(poiItem, input.category, nowIso));
  }

  async getPoi(providerPoiId: string): Promise<Poi | null> {
    const trimmedId = providerPoiId.trim();
    if (!trimmedId) {
      throw new AppError('VALIDATION_ERROR', 400, 'Provider POI ID cannot be empty');
    }

    const url = new URL('/v3/place/detail', this.apiHost);
    url.searchParams.set('key', this.config.apiKey);
    url.searchParams.set('id', trimmedId);

    const rawData = await this.fetchJson<AMapPlaceResponse>(url.toString());

    if (!rawData.pois || !Array.isArray(rawData.pois) || rawData.pois.length === 0) {
      return null;
    }

    const nowIso = new Date().toISOString();
    return this.standardizePoi(rawData.pois[0], undefined, nowIso);
  }

  private standardizePoi(item: AMapPoiItem, forcedCategory?: PoiCategory, sourceUpdatedAt?: string): Poi {
    const location = parseAmapLocation(item.location);
    const category = forcedCategory ?? mapAmapTypeCodeToCategory(item.typecode, item.type);
    const cityAdcode = safeString(item.adcode);
    const cityName = safeString(item.cityname);
    const name = safeString(item.name);
    const address = safeString(item.address);
    const rating = safeRating(item.biz_ext);
    const businessHours = safeBusinessHours(item.biz_ext);
    const images = safePhotos(item.photos);
    const tags = safeTags(item.type);

    return {
      provider: 'amap',
      providerPoiId: item.id,
      cityAdcode: cityAdcode || '000000',
      cityName: cityName || '未知城市',
      name: name || '未命名POI',
      address,
      location,
      category,
      description: null,
      businessHours,
      rating,
      images,
      tags,
      sourceUpdatedAt: sourceUpdatedAt ?? new Date().toISOString()
    };
  }

  private async fetchJson<T>(url: string): Promise<T> {
    return withRetry(async () => {
      let response: Response;

      try {
        response = await fetch(url, {
          method: 'GET',
          headers: {
            'Accept': 'application/json'
          },
          signal: AbortSignal.timeout(this.timeoutMs)
        });
      } catch (err: unknown) {
        if (err instanceof AppError) {
          throw err;
        }
        throw new ProviderError({
          provider: 'amap',
          code: 'PROVIDER_ERROR',
          statusCode: 503,
          message: 'AMap service unavailable',
          retryable: true,
          cause: err
        });
      }

      if (!response.ok) {
        const retryAfterMs = parseRetryAfterHeader(response.headers?.get('Retry-After'));
        if (response.status === 401 || response.status === 403) {
          throw new ProviderError({
            provider: 'amap',
            code: 'UNAUTHORIZED',
            statusCode: 502,
            message: 'AMap provider authentication failed',
            retryable: false
          });
        }
        if (response.status === 429) {
          throw new ProviderError({
            provider: 'amap',
            code: 'PROVIDER_QUOTA_EXCEEDED',
            statusCode: 429,
            message: 'AMap provider rate limit exceeded',
            retryable: true,
            retryAfterMs
          });
        }
        if (response.status === 400) {
          throw new ProviderError({
            provider: 'amap',
            code: 'VALIDATION_ERROR',
            statusCode: 400,
            message: `AMap invalid parameters: ${response.status}`,
            retryable: false
          });
        }
        throw new ProviderError({
          provider: 'amap',
          code: 'PROVIDER_ERROR',
          statusCode: 503,
          message: `AMap provider HTTP error: ${response.status}`,
          retryable: true
        });
      }

      const raw = (await response.json()) as T;
      const anyData = raw as { status?: string; infocode?: string; info?: string };
      if (anyData && anyData.status && anyData.status !== '1') {
        this.handleAMapErrorCode(anyData.infocode || '', anyData.info || '');
      }
      return raw;
    }, this.config.retryOptions);
  }

  private handleAMapErrorCode(infocode: string, info: string): never {
    switch (infocode) {
      case '10001': // INVALID_USER_KEY
      case '10009': // USER_KEY_RECYCLED
        throw new ProviderError({
          provider: 'amap',
          code: 'UNAUTHORIZED',
          statusCode: 502,
          message: `AMap authentication failed: ${info}`,
          retryable: false
        });
      case '10003': // DAILY_QUERY_OVER_LIMIT
      case '10044': // USER_DAILY_QUERY_OVER_LIMIT
      case '10045': // ACCESS_TOO_FREQUENT
        throw new ProviderError({
          provider: 'amap',
          code: 'PROVIDER_QUOTA_EXCEEDED',
          statusCode: 429,
          message: `AMap quota exceeded: ${info}`,
          retryable: true
        });
      case '20000': // INVALID_PARAMS
      case '20001': // MISSING_REQUIRED_PARAMS
      case '20002': // ILLEGAL_REQUEST
        throw new ProviderError({
          provider: 'amap',
          code: 'VALIDATION_ERROR',
          statusCode: 400,
          message: `AMap invalid parameters: ${info}`,
          retryable: false
        });
      default:
        throw new ProviderError({
          provider: 'amap',
          code: 'PROVIDER_ERROR',
          statusCode: 503,
          message: `AMap provider error [${infocode}]: ${info}`,
          retryable: true
        });
    }
  }
}
