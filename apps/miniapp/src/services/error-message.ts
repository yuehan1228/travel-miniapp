import { ApiError } from './api.ts';

export const ERROR_MESSAGES: Record<string, string> = {
  // 400 & Validation
  VALIDATION_ERROR: '输入信息有误，请检查后重试',
  DATE_IN_PAST: '出发日期不能早于今天',
  TRIP_TOO_LONG: '行程规划最多支持10天',
  CITY_NOT_FOUND: '未找到目的地城市，请重新输入',
  DESTINATION_NOT_FOUND: '未找到目的地城市信息，请重新输入',

  // 401 & Auth
  UNAUTHORIZED: '登录状态已失效，请重新进入',
  TOKEN_EXPIRED: '登录状态已失效，请重新进入',
  AUTH_CODE_INVALID: '微信登录授权失败，请重试',

  // 403 & Forbidden
  FORBIDDEN: '暂无权限查看此攻略',
  TRIP_FORBIDDEN: '暂无权限查看此攻略',

  // 404 & Not Found
  TRIP_NOT_FOUND: '攻略不存在或已被删除',
  POI_NOT_FOUND: '未找到相关地点信息',
  WEATHER_NOT_FOUND: '未找到该城市天气信息',

  // 409 & Conflict
  CONFLICT_GENERATING: '攻略正在生成中，请稍后再试',
  GENERATION_ALREADY_ACTIVE: '已有正在进行的生成任务，请直接查看进度',
  TRIP_BUSY: '攻略正在处理中，请稍后刷新',
  CONFLICT: '操作冲突，请稍后刷新',

  // 429 & Rate Limit
  RATE_LIMIT_EXCEEDED: '操作过于频繁，请稍后再试',

  // 500 / 502 / 503 & Upstream Unavailable
  WECHAT_UNAVAILABLE: '微信服务暂时响应超时，请重试',
  WEATHER_UNAVAILABLE: '天气服务暂时无法连接，请稍后重试',
  MAP_UNAVAILABLE: '地图服务暂时无法连接，请稍后重试',
  AI_UNAVAILABLE: 'AI 规划服务繁忙，请稍后重试',
  AI_TIMEOUT: 'AI 规划耗时较长响应超时，请重试',
  GENERATION_FAILED: '攻略生成未完成，请重试',
  GENERATION_VALIDATION_FAILED: '生成结果校验未通过，请重新生成',
  INTERNAL_SERVER_ERROR: '系统繁忙，请稍后重试',

  // Client / Network
  NETWORK_ERROR: '网络连接异常，请检查网络后重试',
  TIMEOUT: '网络请求超时，请检查网络后重试',
  REQUEST_FAILED: '网络请求失败，请稍后重试'
};

const HTTP_STATUS_MESSAGES: Record<number, string> = {
  400: '请求参数有误，请核对',
  401: '登录状态已失效，请重新进入',
  403: '暂无权限查看此攻略',
  404: '攻略不存在或已被删除',
  409: '操作冲突，请稍后刷新',
  429: '操作过于频繁，请稍后再试',
  500: '系统繁忙，请稍后重试',
  502: '服务网关通信异常，请稍后重试',
  503: '服务暂时不可用，请稍后重试',
  504: '上游服务响应超时，请稍后重试'
};

const GENERIC_HTTP_MESSAGES = new Set([
  'request failed',
  'error',
  'unauthorized',
  'forbidden',
  'not found',
  'internal server error',
  'bad request',
  'service unavailable',
  'gateway timeout',
  'conflict',
  'too many requests'
]);

/**
 * 将任意 API 异常或 JS Error 转换为对用户友好且具备行动指引的中文提示
 */
export function formatUserErrorMessage(err: unknown, defaultMsg = '系统繁忙，请稍后重试'): string {
  if (err instanceof ApiError) {
    if (ERROR_MESSAGES[err.code]) {
      return ERROR_MESSAGES[err.code];
    }
    const lowerMsg = (err.message || '').trim().toLowerCase();
    if (lowerMsg && !GENERIC_HTTP_MESSAGES.has(lowerMsg)) {
      return err.message;
    }
    if (HTTP_STATUS_MESSAGES[err.statusCode]) {
      return HTTP_STATUS_MESSAGES[err.statusCode];
    }
    if (err.message) {
      return err.message;
    }
  }

  if (err instanceof Error) {
    const msg = err.message || '';
    if (msg.includes('timeout') || msg.includes('TIMEOUT')) {
      return ERROR_MESSAGES.TIMEOUT;
    }
    if (msg.includes('request:fail') || msg.includes('network') || msg.includes('offline') || msg.includes('Failed to fetch')) {
      return ERROR_MESSAGES.NETWORK_ERROR;
    }
    if (msg && msg !== 'Error') {
      return msg;
    }
  }

  return defaultMsg;
}

/**
 * 判断是否属于网络离线/断网错误
 */
export function isNetworkError(err: unknown): boolean {
  if (err instanceof ApiError) {
    return err.code === 'NETWORK_ERROR' || err.code === 'TIMEOUT' || err.statusCode === 502 || err.statusCode === 504;
  }
  if (err instanceof Error) {
    const msg = err.message.toLowerCase();
    return msg.includes('network') || msg.includes('fail') || msg.includes('offline') || msg.includes('timeout');
  }
  return false;
}
