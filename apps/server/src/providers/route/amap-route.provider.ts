import type { RouteInput, RouteLeg } from '@travel-miniapp/schemas';
import { AppError } from '../../errors.js';
import { ProviderError } from '../provider-error.js';
import { parseRetryAfterHeader, withRetry, type RetryOptions } from '../retry.js';
import type { RouteProvider } from './route-provider.js';
import { getAmapRouteConfig } from './route-mode.js';
import { validateGeoPoint } from '../../modules/routes/haversine.js';

export interface AMapRouteProviderConfig {
  apiKey: string;
  apiHost?: string;
  timeoutMs?: number;
  retryOptions?: RetryOptions;
}

export interface AMapRoutePathItem {
  distance?: string;
  duration?: string;
}

export interface AMapRouteTransitItem {
  distance?: string;
  duration?: string;
}

export interface AMapRouteData {
  distance?: string;
  paths?: AMapRoutePathItem[];
  transits?: AMapRouteTransitItem[];
}

export interface AMapRouteResponse {
  status: string;
  info: string;
  infocode: string;
  count?: string;
  route?: AMapRouteData;
}

function normalizeApiHost(host?: string, defaultHost = 'https://restapi.amap.com'): string {
  if (!host || !host.trim()) return defaultHost;
  const trimmed = host.trim();
  const withProtocol = trimmed.startsWith('http://') || trimmed.startsWith('https://')
    ? trimmed
    : `https://${trimmed}`;
  return withProtocol.replace(/\/$/, '');
}

export class AMapRouteProvider implements RouteProvider {
  private readonly apiHost: string;
  private readonly timeoutMs: number;

  constructor(private readonly config: AMapRouteProviderConfig) {
    if (!config.apiKey) {
      throw new Error('Missing AMap apiKey');
    }
    this.apiHost = normalizeApiHost(config.apiHost);
    this.timeoutMs = config.timeoutMs ?? 5_000;
  }

  async getRoute(input: RouteInput): Promise<RouteLeg> {
    validateGeoPoint(input.origin, 'origin');
    validateGeoPoint(input.destination, 'destination');

    const originStr = `${input.origin.longitude.toFixed(6)},${input.origin.latitude.toFixed(6)}`;
    const destStr = `${input.destination.longitude.toFixed(6)},${input.destination.latitude.toFixed(6)}`;

    const routeConfig = getAmapRouteConfig(input.mode);
    const url = new URL(routeConfig.path, this.apiHost);

    url.searchParams.set('key', this.config.apiKey);
    url.searchParams.set('origin', originStr);
    url.searchParams.set('destination', destStr);

    if (routeConfig.strategy) {
      url.searchParams.set('strategy', routeConfig.strategy);
    }

    if (routeConfig.requiresCity) {
      const city = (input.cityCode || '').trim();
      if (!city) {
        throw new AppError(
          'VALIDATION_ERROR',
          400,
          'cityCode is required for public_transit route planning'
        );
      }
      url.searchParams.set('city', city);
      url.searchParams.set('cityd', city);
    }

    const rawData = await this.fetchJson<AMapRouteResponse>(url.toString());

    const route = rawData.route;
    if (!route) {
      throw new ProviderError({
        provider: 'amap_route',
        code: 'ROUTE_UNAVAILABLE',
        statusCode: 503,
        message: 'No route found between origin and destination',
        retryable: false
      });
    }

    let distanceMeters = 0;
    let durationSeconds = 0;

    if (input.mode === 'public_transit') {
      if (!route.transits || route.transits.length === 0) {
        throw new ProviderError({
          provider: 'amap_route',
          code: 'ROUTE_UNAVAILABLE',
          statusCode: 503,
          message: 'No public transit route found between points',
          retryable: false
        });
      }
      const transit = route.transits[0];
      const distStr = transit.distance || route.distance || '0';
      const durStr = transit.duration || '0';
      distanceMeters = Math.max(0, parseInt(distStr, 10) || 0);
      durationSeconds = Math.max(0, parseInt(durStr, 10) || 0);
    } else {
      if (!route.paths || route.paths.length === 0) {
        throw new ProviderError({
          provider: 'amap_route',
          code: 'ROUTE_UNAVAILABLE',
          statusCode: 503,
          message: `No ${input.mode} route found between points`,
          retryable: false
        });
      }
      const path = route.paths[0];
      const distStr = path.distance || route.distance || '0';
      const durStr = path.duration || '0';
      distanceMeters = Math.max(0, parseInt(distStr, 10) || 0);
      durationSeconds = Math.max(0, parseInt(durStr, 10) || 0);
    }

    // 将秒数转换为整数分钟（四舍五入）
    const durationMinutes = Math.round(durationSeconds / 60);

    return {
      mode: input.mode,
      durationMinutes,
      distanceMeters,
      source: 'route_provider'
    };
  }

  private async fetchJson<T>(url: string): Promise<T> {
    return withRetry(async () => {
      let response: Response;

      try {
        response = await fetch(url, {
          method: 'GET',
          headers: {
            Accept: 'application/json'
          },
          signal: AbortSignal.timeout(this.timeoutMs)
        });
      } catch (err: unknown) {
        if (err instanceof AppError) {
          throw err;
        }
        throw new ProviderError({
          provider: 'amap_route',
          code: 'PROVIDER_ERROR',
          statusCode: 503,
          message: 'AMap route service unavailable',
          retryable: true,
          cause: err
        });
      }

      if (!response.ok) {
        const retryAfterMs = parseRetryAfterHeader(response.headers?.get('Retry-After'));
        if (response.status === 401 || response.status === 403) {
          throw new ProviderError({
            provider: 'amap_route',
            code: 'UNAUTHORIZED',
            statusCode: 502,
            message: 'AMap route provider authentication failed',
            retryable: false
          });
        }
        if (response.status === 429) {
          throw new ProviderError({
            provider: 'amap_route',
            code: 'PROVIDER_QUOTA_EXCEEDED',
            statusCode: 429,
            message: 'AMap route provider rate limit exceeded',
            retryable: true,
            retryAfterMs
          });
        }
        throw new ProviderError({
          provider: 'amap_route',
          code: 'PROVIDER_ERROR',
          statusCode: 503,
          message: `AMap route provider HTTP error: ${response.status}`,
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
          provider: 'amap_route',
          code: 'UNAUTHORIZED',
          statusCode: 502,
          message: `AMap authentication failed: ${info}`,
          retryable: false
        });
      case '10003': // DAILY_QUERY_OVER_LIMIT
      case '10044': // USER_DAILY_QUERY_OVER_LIMIT
      case '10045': // ACCESS_TOO_FREQUENT
        throw new ProviderError({
          provider: 'amap_route',
          code: 'PROVIDER_QUOTA_EXCEEDED',
          statusCode: 429,
          message: `AMap quota exceeded: ${info}`,
          retryable: true
        });
      case '20000': // INVALID_PARAMS
      case '20001': // MISSING_REQUIRED_PARAMS
      case '20002': // ILLEGAL_REQUEST
        throw new ProviderError({
          provider: 'amap_route',
          code: 'VALIDATION_ERROR',
          statusCode: 400,
          message: `AMap invalid parameters: ${info}`,
          retryable: false
        });
      case '30000': // ROUTE_FAIL / NO_ROUTE
      case '30001': // START_END_TOO_FAR
      case '30002': // POINT_NOT_FOUND
        throw new ProviderError({
          provider: 'amap_route',
          code: 'ROUTE_UNAVAILABLE',
          statusCode: 503,
          message: `AMap route unavailable [${infocode}]: ${info}`,
          retryable: false
        });
      default:
        throw new ProviderError({
          provider: 'amap_route',
          code: 'PROVIDER_ERROR',
          statusCode: 503,
          message: `AMap route provider error [${infocode}]: ${info}`,
          retryable: true
        });
    }
  }
}
