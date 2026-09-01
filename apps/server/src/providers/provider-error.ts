import { AppError } from '../errors.js';

export interface ProviderErrorOptions {
  provider: string;
  code: string;
  statusCode: number;
  message: string;
  retryable?: boolean;
  retryAfterMs?: number;
  cause?: unknown;
}

export class ProviderError extends AppError {
  readonly provider: string;
  readonly retryable: boolean;
  readonly retryAfterMs?: number;
  readonly cause?: unknown;

  constructor(options: ProviderErrorOptions) {
    super(options.code, options.statusCode, options.message);
    this.name = 'ProviderError';
    this.provider = options.provider;
    this.retryable =
      options.retryable ??
      (options.statusCode === 429 || options.statusCode >= 500);
    this.retryAfterMs = options.retryAfterMs;
    this.cause = options.cause;
  }
}

