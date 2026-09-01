import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ServerConfig } from '../config.js';
import { AppError } from '../errors.js';

export interface RateLimitOptions {
  config?: Partial<ServerConfig>;
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

export function registerRateLimitHooks(app: FastifyInstance, config?: Partial<ServerConfig>): void {
  const cfg = config ?? {};
  const windowMs = cfg.rateLimitWindowMs ?? 60_000;
  const loginMax = cfg.rateLimitLoginMax ?? 20;
  const generateMax = cfg.rateLimitGenerateMax ?? 5;
  const poiMax = cfg.rateLimitPoiMax ?? 60;
  const weatherMax = cfg.rateLimitWeatherMax ?? 60;
  const globalMax = cfg.rateLimitGlobalMax ?? 300;

  const store = new Map<string, BucketEntry>();

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of store.entries()) {
      if (entry.resetAt <= now) {
        store.delete(key);
      }
    }
  }, Math.max(10_000, windowMs));
  cleanupTimer.unref();

  app.addHook('onClose', (_instance, done) => {
    clearInterval(cleanupTimer);
    done();
  });

  function getClientIdentifier(request: FastifyRequest): string {
    const userId = request.user?.id;
    if (userId) return `u:${userId}`;
    const forwarded = request.headers['x-forwarded-for'];
    if (typeof forwarded === 'string') {
      return `ip:${forwarded.split(',')[0].trim()}`;
    }
    return `ip:${request.ip || '127.0.0.1'}`;
  }

  function getLimitForRoute(url: string, method: string): { limit: number; bucketName: string } {
    const path = url.split('?')[0];

    if (path.includes('/health/')) {
      return { limit: Infinity, bucketName: 'health' };
    }

    if (path.includes('/auth/login')) {
      return { limit: loginMax, bucketName: 'login' };
    }

    if (
      path.includes('/generate') ||
      path.includes('/regenerate-day') ||
      path.includes('/replace-item') ||
      path.includes('/adjust')
    ) {
      return { limit: generateMax, bucketName: 'generate' };
    }

    if (method === 'POST' && path === '/api/v1/trips') {
      return { limit: generateMax * 2, bucketName: 'create_trip' };
    }

    if (path.includes('/pois')) {
      return { limit: poiMax, bucketName: 'poi' };
    }

    if (path.includes('/weather')) {
      return { limit: weatherMax, bucketName: 'weather' };
    }

    return { limit: globalMax, bucketName: 'global' };
  }

  app.addHook('onRequest', async (request, reply) => {
    const { limit, bucketName } = getLimitForRoute(request.url, request.method);
    if (limit === Infinity) {
      return;
    }

    const clientId = getClientIdentifier(request);
    const key = `${bucketName}:${clientId}`;
    const now = Date.now();

    let entry = store.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 1, resetAt: now + windowMs };
      store.set(key, entry);
    } else {
      entry.count++;
    }

    const remaining = Math.max(0, limit - entry.count);
    const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

    reply.header('X-RateLimit-Limit', limit);
    reply.header('X-RateLimit-Remaining', remaining);
    reply.header('X-RateLimit-Reset', Math.ceil(entry.resetAt / 1000));

    if (entry.count > limit) {
      reply.header('Retry-After', retryAfterSeconds);
      throw new AppError(
        'RATE_LIMIT_EXCEEDED',
        429,
        `Rate limit exceeded for ${bucketName}. Try again in ${retryAfterSeconds} seconds.`
      );
    }
  });
}

export const rateLimitPlugin = async (app: FastifyInstance, options: RateLimitOptions) => {
  registerRateLimitHooks(app, options.config);
};

