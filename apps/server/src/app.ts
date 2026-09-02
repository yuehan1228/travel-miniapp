import Fastify, {
  type FastifyError,
  type FastifyRequest,
  type FastifyServerOptions
} from 'fastify';
import type { ServerConfig } from './config.js';
import type { Database } from './db/client.js';
import { AppError } from './errors.js';
import { createAuthHook, createOptionalAuthHook } from './modules/auth/auth.plugin.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { AuthService } from './modules/auth/auth.service.js';
import { tripRoutes } from './modules/trips/trip.routes.js';
import { generationRoutes } from './modules/trips/generation.routes.js';
import { TripService } from './modules/trips/trip.service.js';
import { TripVersionService } from './modules/trips/trip-version.service.js';
import { weatherRoutes } from './modules/weather/weather.routes.js';
import { WeatherService } from './modules/weather/weather.service.js';
import { WeatherRepository } from './modules/weather/weather.repository.js';
import { poiRoutes } from './modules/pois/poi.routes.js';
import { PoiService } from './modules/pois/poi.service.js';
import { PoiRepository } from './modules/pois/poi.repository.js';
import { favoriteRoutes } from './modules/favorites/favorite.routes.js';
import { FavoriteService } from './modules/favorites/favorite.service.js';
import type { WechatProvider } from './providers/wechat/wechat.provider.js';
import { StubWeatherProvider, type WeatherProvider } from './providers/weather/weather-provider.js';
import { StubMapProvider, type MapProvider } from './providers/map/map-provider.js';
import type { LLMProvider } from './providers/llm/index.js';
import type { RouteProvider } from './providers/route/route-provider.js';
import { registerRateLimitHooks } from './plugins/rate-limit.js';
import { registerSecurityHooks } from './plugins/security.js';

const healthResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['data', 'requestId'],
  properties: {
    data: {
      type: 'object',
      additionalProperties: false,
      required: ['status'],
      properties: {
        status: { type: 'string', const: 'ok' }
      }
    },
    requestId: { type: 'string' }
  }
} as const;

export type AppDependencies =
  | Pick<Database, 'isReady'>
  | {
      database?: Database;
      wechatProvider?: WechatProvider;
      weatherProvider?: WeatherProvider;
      weatherService?: WeatherService;
      mapProvider?: MapProvider;
      llmProvider?: LLMProvider;
      routeProvider?: RouteProvider;
      poiService?: PoiService;
      favoriteService?: FavoriteService;
      tripVersionService?: TripVersionService;
      workerHealthy?: () => boolean;
      config?: Partial<ServerConfig>;
    };

export function buildApp(
  options: FastifyServerOptions = {},
  dependencies?: AppDependencies
) {
  const app = Fastify({ bodyLimit: 64 * 1024, ...options });

  app.addContentTypeParser(
    'application/json',
    { parseAs: 'string' },
    (_req, body, done) => {
      if (!body || (typeof body === 'string' && body.trim() === '')) {
        done(null, undefined);
        return;
      }
      try {
        const json = JSON.parse(body as string);
        done(null, json);
      } catch (err: any) {
        err.statusCode = 400;
        done(err, undefined);
      }
    }
  );

  const config = dependencies && !('isReady' in dependencies) ? dependencies.config : undefined;
  registerSecurityHooks(app, config);
  registerRateLimitHooks(app, config);

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      if (error.statusCode >= 500) {
        request.log.error(error);
      }
      return reply.status(error.statusCode).send({
        error: { code: error.code, message: error.message },
        requestId: request.id
      });
    }

    const fastifyError = error as Partial<FastifyError> & { statusCode?: number };

    if (fastifyError.validation) {
      return reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: fastifyError.message ?? 'Validation failed' },
        requestId: request.id
      });
    }

    if (fastifyError.statusCode === 413) {
      return reply.status(413).send({
        error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large' },
        requestId: request.id
      });
    }

    if (fastifyError.statusCode && fastifyError.statusCode >= 400 && fastifyError.statusCode < 500) {
      return reply.status(fastifyError.statusCode).send({
        error: { code: 'BAD_REQUEST', message: fastifyError.message ?? 'Bad request' },
        requestId: request.id
      });
    }

    request.log.error(error);
    return reply.status(500).send({
      error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
      requestId: request.id
    });
  });

  app.setNotFoundHandler((request, reply) => reply.status(404).send({
    error: { code: 'NOT_FOUND', message: 'Not found' },
    requestId: request.id
  }));

  const dbDependency = dependencies
    ? 'isReady' in dependencies
      ? dependencies
      : dependencies.database
    : undefined;

  const liveHealthHandler = async (request: FastifyRequest) => ({
    data: { status: 'ok' },
    requestId: request.id
  });

  const readyHealthHandler = async (request: FastifyRequest) => {
    if (!dbDependency) {
      throw new AppError('DATABASE_UNAVAILABLE', 503, 'Database unavailable');
    }

    try {
      await dbDependency.isReady();
    } catch {
      throw new AppError('DATABASE_UNAVAILABLE', 503, 'Database unavailable');
    }

    if (dependencies && !('isReady' in dependencies)) {
      if (dependencies.workerHealthy && !dependencies.workerHealthy()) {
        throw new AppError('SERVICE_UNAVAILABLE', 503, 'Worker is not healthy');
      }

      if (dependencies.config?.nodeEnv === 'production') {
        const cfg = dependencies.config;
        if (!cfg.amapApiKey || !cfg.qweatherApiKey || !cfg.llmApiKey || !cfg.wechatAppId) {
          throw new AppError('SERVICE_UNAVAILABLE', 503, 'Production provider configuration is incomplete');
        }
      }
    }

    return {
      data: { status: 'ok' },
      requestId: request.id
    };
  };

  for (const path of ['/health/live', '/api/v1/health/live']) {
    app.get(path, { schema: { response: { 200: healthResponseSchema } } }, liveHealthHandler);
  }

  for (const path of ['/health/ready', '/api/v1/health/ready']) {
    app.get(path, { schema: { response: { 200: healthResponseSchema } } }, readyHealthHandler);
  }

  if (dependencies && !('isReady' in dependencies)) {
    const {
      database,
      wechatProvider,
      weatherProvider,
      weatherService,
      mapProvider,
      llmProvider,
      routeProvider,
      poiService,
      favoriteService,
      tripVersionService,
      config
    } = dependencies;

    if (database && config?.jwtSecret) {
      const authHook = createAuthHook(config.jwtSecret);
      const optionalAuthHook = createOptionalAuthHook(config.jwtSecret);

      if (wechatProvider) {
        const authService = new AuthService(database.db, wechatProvider, {
          jwtSecret: config.jwtSecret,
          jwtExpiresInSeconds: config.jwtExpiresInSeconds ?? 7 * 24 * 3600
        });

        app.register(authRoutes, { prefix: '/api/v1/auth', authService });
      }

      const tripService = new TripService(database.db);
      const finalTripVersionService = tripVersionService ?? new TripVersionService(database.db);
      app.register(tripRoutes, {
        prefix: '/api/v1',
        tripService,
        tripVersionService: finalTripVersionService,
        authHook,
        optionalAuthHook
      });

      const finalWeatherService = weatherService ?? (() => {
        const weatherProviderInstance = weatherProvider ?? new StubWeatherProvider();
        const weatherRepo = new WeatherRepository(database.db);
        return new WeatherService(weatherProviderInstance, weatherRepo);
      })();

      app.register(generationRoutes, {
        prefix: '/api/v1',
        tripService,
        authHook,
        llmProvider,
        mapProvider,
        weatherService: finalWeatherService,
        routeProvider
      });

      const finalFavoriteService = favoriteService ?? new FavoriteService(database.db);
      app.register(favoriteRoutes, { prefix: '/api/v1', favoriteService: finalFavoriteService, authHook });
      app.register(weatherRoutes, { prefix: '/api/v1', weatherService: finalWeatherService, authHook });

      const finalPoiService = poiService ?? (() => {
        const mapProviderInstance = mapProvider ?? new StubMapProvider();
        const poiRepo = new PoiRepository(database.db);
        return new PoiService(mapProviderInstance, poiRepo);
      })();
      app.register(poiRoutes, { prefix: '/api/v1', poiService: finalPoiService, authHook });
    }
  }

  return app;
}
