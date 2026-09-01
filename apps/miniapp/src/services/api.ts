import Taro from '@tarojs/taro';
import { clearSession, getValidToken, login } from './auth.ts';

export class ApiError extends Error {
  readonly code: string;
  readonly statusCode: number;
  readonly requestId?: string;

  constructor(code: string, statusCode: number, message: string, requestId?: string) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
    this.requestId = requestId;
    this.name = 'ApiError';
  }
}

export interface RequestOptions<T = any> {
  url: string;
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  data?: any;
  header?: Record<string, string>;
  skipAuth?: boolean;
  _retryCount?: number;
}

export function getApiBaseUrl(): string {
  return process.env.TARO_APP_API_BASE_URL || 'http://127.0.0.1:3000/api/v1';
}

export async function request<T>(options: RequestOptions): Promise<T> {
  const baseUrl = getApiBaseUrl();
  const fullUrl = options.url.startsWith('http://') || options.url.startsWith('https://')
    ? options.url
    : `${baseUrl.replace(/\/$/, '')}/${options.url.replace(/^\//, '')}`;

  const headers: Record<string, string> = { ...options.header };
  if (options.data !== undefined && headers['content-type'] === undefined) {
    headers['content-type'] = 'application/json';
  }

  if (!options.skipAuth) {
    let token = getValidToken();
    if (!token) {
      token = await login();
    }
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await Taro.request({
    url: fullUrl,
    method: options.method ?? 'GET',
    data: options.data,
    header: headers
  });

  const statusCode = response.statusCode;
  const body = response.data as any;

  if (statusCode >= 200 && statusCode < 300) {
    if (body && typeof body === 'object' && 'data' in body) {
      return body.data as T;
    }
    return body as T;
  }

  if (statusCode === 401 && !options.skipAuth && (options._retryCount ?? 0) < 1) {
    clearSession();
    await login(true);
    return request<T>({
      ...options,
      _retryCount: (options._retryCount ?? 0) + 1
    });
  }

  const code = body?.error?.code ?? 'REQUEST_FAILED';
  const message = body?.error?.message ?? 'Request failed';
  const requestId = body?.requestId;

  throw new ApiError(code, statusCode, message, requestId);
}
