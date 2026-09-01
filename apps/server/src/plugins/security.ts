import type { FastifyInstance } from 'fastify';
import type { ServerConfig } from '../config.js';

export interface SecurityPluginOptions {
  config?: Partial<ServerConfig>;
}

export function registerSecurityHooks(app: FastifyInstance, config?: Partial<ServerConfig>): void {
  const isProduction = config?.nodeEnv === 'production';

  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    reply.header('X-XSS-Protection', '1; mode=block');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');

    if (isProduction || request.headers['x-forwarded-proto'] === 'https') {
      reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
  });

  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin;

    if (!origin) {
      return;
    }

    const allowedOrigins = ['https://servicewechat.com', 'http://localhost:3000', 'http://127.0.0.1:3000'];
    const isAllowed = allowedOrigins.some((allowed) => origin === allowed || origin.startsWith('https://servicewechat.com'));

    if (isAllowed) {
      reply.header('Access-Control-Allow-Origin', origin);
      reply.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      reply.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Request-ID');
      reply.header('Access-Control-Max-Age', '86400');
    }

    if (request.method === 'OPTIONS') {
      return reply.status(204).send();
    }
  });
}

export const securityPlugin = async (app: FastifyInstance, options: SecurityPluginOptions) => {
  registerSecurityHooks(app, options.config);
};

