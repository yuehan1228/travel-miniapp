import { createHash, randomUUID } from 'node:crypto';

export const SENSITIVE_KEYS = new Set([
  'code',
  'token',
  'openid',
  'unionid',
  'apikey',
  'api_key',
  'secret',
  'jwtsecret',
  'password',
  'authorization',
  'cookie',
  'prompt',
  'systemprompt',
  'userprompt',
  'additionalrequirements',
  'sessionkey',
  'session_key',
  'wechatappsecret',
  'sharetoken'
]);

/**
 * 递归清洗对象中的敏感字段（token, openid, code, apiKey, prompt, 私有自由文本等）
 */
export function maskSensitiveData<T>(data: T): T {
  if (data === null || data === undefined) {
    return data;
  }

  if (typeof data === 'string') {
    // 隐藏 Bearer token 格式字符串
    if (data.toLowerCase().startsWith('bearer ')) {
      return '[REDACTED_BEARER_TOKEN]' as unknown as T;
    }
    return data.replace(
      /([?&](?:code|token|shareToken|access_token|apiKey|secret)=)[^&#]*/gi,
      '$1[REDACTED]'
    ) as unknown as T;
  }

  if (Array.isArray(data)) {
    return data.map((item) => maskSensitiveData(item)) as unknown as T;
  }

  if (typeof data === 'object' && !(data instanceof Date)) {
    const sanitized: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (SENSITIVE_KEYS.has(normalizedKey)) {
        sanitized[key] = '[REDACTED]';
      } else {
        sanitized[key] = maskSensitiveData(value);
      }
    }
    return sanitized as T;
  }

  return data;
}

/**
 * 生成 64 位的不可逆 SHA-256 结构化请求签名哈希
 */
export function hashPayload(payload: unknown): string {
  const normalized = typeof payload === 'string' ? payload : JSON.stringify(maskSensitiveData(payload));
  return createHash('sha256').update(normalized || '').digest('hex');
}

/**
 * 生成或提取 TraceId
 */
export function generateTraceId(): string {
  return randomUUID();
}
