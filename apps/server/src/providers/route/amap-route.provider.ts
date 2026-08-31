import type {
  GeoPoint,
  RouteInput,
  RouteLeg,
  TransportMode
} from '@travel-miniapp/schemas';
import { AppError } from '../../errors.js';
import type { RouteProvider } from './route-provider.js';
import { getAmapRouteConfig } from './route-mode.js';
import { validateGeoPoint } from '../../modules/routes/haversine.js';

export interface AMapRouteProviderConfig {
  apiKey: string;
  apiHost?: string;
  timeoutMs?: number;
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

export class AMapRouteProvider implements RouteProvider {
  private readonly apiHost: string;
  private readonly timeoutMs: number;

  constructor(private readonly config: AMapRouteProviderConfig) {
    if (!config.apiKey) {
      throw new Error('Missing AMap apiKey');
    }
    this.apiHost = (config.apiHost ?? 'https://restapi.amap.com').replace(/\/$/, '');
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

    if (rawData.status !== '1') {
      this.handleAMapErrorCode(rawData.infocode, rawData.info);
    }

    const route = rawData.route;
    if (!route) {
      throw new AppError('ROUTE_UNAVAILABLE', 503, 'No route found between origin and destination');
    }

    let distanceMeters = 0;
    let durationSeconds = 0;

    if (input.mode === 'public_transit') {
      if (!route.transits || route.transits.length === 0) {
        throw new AppError(
          'ROUTE_UNAVAILABLE',
          503,
          'No public transit route found between points'
        );
      }
      const transit = route.transits[0];
      const distStr = transit.distance || route.distance || '0';
      const durStr = transit.duration || '0';
      distanceMeters = Math.max(0, parseInt(distStr, 10) || 0);
      durationSeconds = Math.max(0, parseInt(durStr, 10) || 0);
    } else {
      if (!route.paths || route.paths.length === 0) {
        throw new AppError(
          'ROUTE_UNAVAILABLE',
          503,
          `No ${input.mode} route found between points`
        );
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
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json'
        },
        signal: AbortSignal.timeout(this.timeoutMs)
      });

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new AppError('UNAUTHORIZED', 502, 'AMap route provider authentication failed');
        }
        if (response.status === 429) {
          throw new AppError(
            'PROVIDER_QUOTA_EXCEEDED',
            429,
            'AMap route provider rate limit exceeded'
          );
        }
        throw new AppError(
          'PROVIDER_ERROR',
          503,
          `AMap route provider HTTP error: ${response.status}`
        );
      }

      return (await response.json()) as T;
    } catch (err: unknown) {
      if (err instanceof AppError) {
        throw err;
      }
      throw new AppError('PROVIDER_ERROR', 503, 'AMap route service unavailable');
    }
  }

  private handleAMapErrorCode(infocode: string, info: string): never {
    switch (infocode) {
      case '10001': // INVALID_USER_KEY
      case '10009': // USER_KEY_RECYCLED
        throw new AppError('UNAUTHORIZED', 502, `AMap authentication failed: ${info}`);
      case '10003': // DAILY_QUERY_OVER_LIMIT
      case '10044': // USER_DAILY_QUERY_OVER_LIMIT
      case '10045': // ACCESS_TOO_FREQUENT
        throw new AppError('PROVIDER_QUOTA_EXCEEDED', 429, `AMap quota exceeded: ${info}`);
      case '20000': // INVALID_PARAMS
      case '20001': // MISSING_REQUIRED_PARAMS
      case '20002': // ILLEGAL_REQUEST
        throw new AppError('VALIDATION_ERROR', 400, `AMap invalid parameters: ${info}`);
      case '30000': // ROUTE_FAIL / NO_ROUTE
      case '30001': // START_END_TOO_FAR
      case '30002': // POINT_NOT_FOUND
        throw new AppError('ROUTE_UNAVAILABLE', 503, `AMap route unavailable [${infocode}]: ${info}`);
      default:
        throw new AppError(
          'PROVIDER_ERROR',
          503,
          `AMap route provider error [${infocode}]: ${info}`
        );
    }
  }
}

