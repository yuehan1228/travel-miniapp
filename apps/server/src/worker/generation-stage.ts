import { ProviderError } from '../providers/provider-error.js';

export type GenerationWorkflowStage =
  | 'queued'
  | 'parsing_requirements'
  | 'fetching_weather'
  | 'searching_pois'
  | 'planning_routes'
  | 'generating_plan'
  | 'validating_saving'
  | 'succeeded'
  | 'failed';

export const STAGE_PROGRESS_MAP: Record<GenerationWorkflowStage, number> = {
  queued: 0,
  parsing_requirements: 15,
  fetching_weather: 30,
  searching_pois: 50,
  planning_routes: 70,
  generating_plan: 85,
  validating_saving: 95,
  succeeded: 100,
  failed: 100
};

/**
 * 判定错误是否属于可重试的临时/供应商错误（网络超时、429限流、503服务不可用）
 */
export function isRetryableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;

  if (error instanceof ProviderError) {
    return error.retryable;
  }

  const err = error as { code?: string; statusCode?: number; name?: string; message?: string; retryable?: boolean };
  if (typeof err.retryable === 'boolean') {
    return err.retryable;
  }

  const code = err.code ?? '';

  if (
    code === 'PROVIDER_QUOTA_EXCEEDED' ||
    code === 'PROVIDER_ERROR' ||
    code === 'WEATHER_UNAVAILABLE' ||
    code === 'AI_UNAVAILABLE' ||
    code === 'AI_TIMEOUT' ||
    code === 'DATABASE_UNAVAILABLE' ||
    code === 'WECHAT_UNAVAILABLE' ||
    err.statusCode === 429 ||
    err.statusCode === 503 ||
    err.name === 'TimeoutError' ||
    err.name === 'AbortError'
  ) {
    return true;
  }

  return false;
}
