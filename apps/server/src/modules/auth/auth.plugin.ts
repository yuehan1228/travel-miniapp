import type { FastifyRequest } from 'fastify';
import { AppError } from '../../errors.js';
import { verifyJwt } from './jwt.js';

declare module 'fastify' {
  interface FastifyRequest {
    user?: {
      id: string;
    };
  }
}

export function createAuthHook(jwtSecret: string) {
  return async function authenticate(request: FastifyRequest): Promise<void> {
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError('UNAUTHORIZED', 401, 'Missing or invalid authorization header');
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new AppError('UNAUTHORIZED', 401, 'Missing or invalid authorization header');
    }

    const payload = verifyJwt(token, jwtSecret);
    request.user = { id: payload.sub };
  };
}

export function createOptionalAuthHook(jwtSecret: string) {
  return async function optionalAuthenticate(request: FastifyRequest): Promise<void> {
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return;
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return;
    }

    try {
      const payload = verifyJwt(token, jwtSecret);
      request.user = { id: payload.sub };
    } catch {
      // Invalid/expired token on optional auth leaves user unauthenticated
    }
  };
}

