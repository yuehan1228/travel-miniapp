import Fastify, { type FastifyError, type FastifyServerOptions } from 'fastify';
import type { ServerConfig } from './config.js';
import type { Database } from './db/client.js';
import { AppError } from './errors.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { AuthService } from './modules/auth/auth.service.js';
import type { WechatProvider } from './providers/wechat/wechat.provider.js';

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
      config?: Partial<ServerConfig>;
    };

export function buildApp(
  options: FastifyServerOptions = {},
  dependencies?: AppDependencies
) {
  const app = Fastify(options);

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

  app.get('/health/live', { schema: { response: { 200: healthResponseSchema } } }, async (request) => ({
    data: { status: 'ok' },
    requestId: request.id
  }));

  app.get('/health/ready', { schema: { response: { 200: healthResponseSchema } } }, async (request) => {
    if (!dbDependency) {
      throw new AppError('DATABASE_UNAVAILABLE', 503, 'Database unavailable');
    }

    try {
      await dbDependency.isReady();
    } catch {
      throw new AppError('DATABASE_UNAVAILABLE', 503, 'Database unavailable');
    }

    return {
      data: { status: 'ok' },
      requestId: request.id
    };
  });

  if (dependencies && !('isReady' in dependencies)) {
    const { database, wechatProvider, config } = dependencies;
    if (database && wechatProvider && config?.jwtSecret) {
      const authService = new AuthService(database.db, wechatProvider, {
        jwtSecret: config.jwtSecret,
        jwtExpiresInSeconds: config.jwtExpiresInSeconds ?? 7 * 24 * 3600
      });

      app.register(authRoutes, { prefix: '/api/v1/auth', authService });
    }
  }

  return app;
}
