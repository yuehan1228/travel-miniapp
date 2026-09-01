import { ProviderError } from './provider-error.js';

export interface RetryOptions {
  maxRetries?: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
  backoffFactor?: number;
  sleep?: (ms: number) => Promise<void>;
  isRetryable?: (error: unknown) => boolean;
}

export function parseRetryAfterHeader(headerValue?: string | null): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  if (!trimmed) return undefined;

  // 1. 尝试以整数秒解析 (如 "120")
  const seconds = Number(trimmed);
  if (!Number.isNaN(seconds) && seconds >= 0) {
    return Math.round(seconds * 1000);
  }

  // 2. 尝试以 HTTP Date 解析 (如 "Wed, 21 Oct 2026 07:28:00 GMT")
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    const diff = dateMs - Date.now();
    return Math.max(0, diff);
  }

  return undefined;
}

export function isRetryableProviderError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;

  if (error instanceof ProviderError) {
    return error.retryable;
  }

  const err = error as { code?: string; statusCode?: number; name?: string; retryable?: boolean };
  if (typeof err.retryable === 'boolean') {
    return err.retryable;
  }

  if (
    err.code === 'PROVIDER_QUOTA_EXCEEDED' ||
    err.code === 'PROVIDER_ERROR' ||
    err.code === 'WEATHER_UNAVAILABLE' ||
    err.code === 'AI_UNAVAILABLE' ||
    err.code === 'AI_TIMEOUT' ||
    err.code === 'WECHAT_UNAVAILABLE' ||
    err.statusCode === 429 ||
    (typeof err.statusCode === 'number' && err.statusCode >= 500 && err.statusCode !== 502) ||
    err.name === 'TimeoutError' ||
    err.name === 'AbortError' ||
    err.name === 'TypeError'
  ) {
    return true;
  }

  return false;
}

/**
 * 仅对幂等请求进行有限重试，严防无限重试和重试风暴，且尊重 Retry-After
 */
export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const maxRetries = Math.max(0, options.maxRetries ?? 2);
  const initialDelay = options.initialDelayMs ?? 200;
  const maxDelay = options.maxDelayMs ?? 2000;
  const backoffFactor = options.backoffFactor ?? 2;
  const sleepFn = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const checkRetryable = options.isRetryable ?? isRetryableProviderError;

  let attempt = 0;
  while (true) {
    attempt++;
    try {
      return await fn(attempt);
    } catch (err: unknown) {
      const isRetryable = checkRetryable(err);
      if (!isRetryable || attempt > maxRetries) {
        throw err;
      }

      let delay = Math.min(maxDelay, initialDelay * Math.pow(backoffFactor, attempt - 1));
      if (err instanceof ProviderError && typeof err.retryAfterMs === 'number') {
        delay = Math.min(maxDelay, Math.max(delay, err.retryAfterMs));
      }

      await sleepFn(delay);
    }
  }
}

