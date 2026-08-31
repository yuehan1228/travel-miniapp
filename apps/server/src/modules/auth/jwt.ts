import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppError } from '../../errors.js';

export interface JwtPayload {
  sub: string;
  iat: number;
  exp: number;
  [key: string]: unknown;
}

export function signJwt(
  payload: { sub: string; [key: string]: unknown },
  secret: string,
  expiresInSeconds: number
): { token: string; expiresAt: Date } {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + expiresInSeconds;
  const fullPayload: JwtPayload = { ...payload, iat, exp };

  const encodedHeader = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const encodedPayload = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const dataToSign = `${encodedHeader}.${encodedPayload}`;

  const signature = createHmac('sha256', secret).update(dataToSign).digest('base64url');
  const token = `${dataToSign}.${signature}`;

  return {
    token,
    expiresAt: new Date(exp * 1000)
  };
}

export function verifyJwt(token: string, secret: string): JwtPayload {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new AppError('UNAUTHORIZED', 401, 'Invalid token structure');
  }

  const [encodedHeader, encodedPayload, signature] = parts;
  const dataToSign = `${encodedHeader}.${encodedPayload}`;
  const expectedSignature = createHmac('sha256', secret).update(dataToSign).digest('base64url');

  const sigBuf = Buffer.from(signature);
  const expectedBuf = Buffer.from(expectedSignature);

  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    throw new AppError('UNAUTHORIZED', 401, 'Invalid token signature');
  }

  let payload: JwtPayload;
  try {
    const jsonStr = Buffer.from(encodedPayload, 'base64url').toString('utf8');
    payload = JSON.parse(jsonStr);
  } catch {
    throw new AppError('UNAUTHORIZED', 401, 'Invalid token payload');
  }

  if (typeof payload.sub !== 'string' || !payload.sub) {
    throw new AppError('UNAUTHORIZED', 401, 'Invalid token claims');
  }

  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp === 'number' && payload.exp < now) {
    throw new AppError('TOKEN_EXPIRED', 401, 'Token expired');
  }

  return payload;
}

