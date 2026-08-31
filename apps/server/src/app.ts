import Fastify, { type FastifyServerOptions } from 'fastify';
import type { Database } from './db/client.js';
import { AppError } from './errors.js';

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

export function buildApp(options: FastifyServerOptions = {}, database?: Pick<Database, 'isReady'>) {
  const app = Fastify(options);

  app.setErrorHandler((error, request, reply) => {
    const appError = error instanceof AppError
      ? error
      : new AppError('INTERNAL_ERROR', 500, 'Internal server error');

    if (appError.statusCode >= 500) {
      request.log.error(error);
    }

    return reply.status(appError.statusCode).send({
      error: { code: appError.code, message: appError.message },
      requestId: request.id
    });
  });

  app.setNotFoundHandler((request, reply) => reply.status(404).send({
    error: { code: 'NOT_FOUND', message: 'Not found' },
    requestId: request.id
  }));

  app.get('/health/live', { schema: { response: { 200: healthResponseSchema } } }, async (request) => ({
    data: { status: 'ok' },
    requestId: request.id
  }));

  app.get('/health/ready', { schema: { response: { 200: healthResponseSchema } } }, async (request) => {
    if (!database) {
      throw new AppError('DATABASE_UNAVAILABLE', 503, 'Database unavailable');
    }

    try {
      await database.isReady();
    } catch {
      throw new AppError('DATABASE_UNAVAILABLE', 503, 'Database unavailable');
    }

    return {
      data: { status: 'ok' },
      requestId: request.id
    };
  });

  return app;
}
