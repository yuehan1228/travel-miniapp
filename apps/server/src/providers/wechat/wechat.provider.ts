import { AppError } from '../../errors.js';
import { ProviderError } from '../provider-error.js';
import { parseRetryAfterHeader, withRetry, type RetryOptions } from '../retry.js';

export interface WechatSessionResult {
  openid: string;
  unionid?: string | null;
}

export interface WechatProvider {
  code2Session(code: string): Promise<WechatSessionResult>;
}

export interface WechatProviderConfig {
  appId: string;
  appSecret: string;
  timeoutMs?: number;
  baseUrl?: string;
  retryOptions?: RetryOptions;
}

export class HttpWechatProvider implements WechatProvider {
  constructor(private readonly config: WechatProviderConfig) {}

  async code2Session(code: string): Promise<WechatSessionResult> {
    const baseUrl = this.config.baseUrl ?? 'https://api.weixin.qq.com';
    const url = new URL('/sns/jscode2session', baseUrl);
    url.searchParams.set('appid', this.config.appId);
    url.searchParams.set('secret', this.config.appSecret);
    url.searchParams.set('js_code', code);
    url.searchParams.set('grant_type', 'authorization_code');

    return withRetry(async () => {
      let response: Response;

      try {
        response = await fetch(url.toString(), {
          method: 'GET',
          signal: AbortSignal.timeout(this.config.timeoutMs ?? 5_000)
        });
      } catch (error: unknown) {
        if (error instanceof AppError) {
          throw error;
        }
        throw new ProviderError({
          provider: 'wechat',
          code: 'WECHAT_UNAVAILABLE',
          statusCode: 502,
          message: 'Wechat service unavailable',
          retryable: true,
          cause: error
        });
      }

      if (!response.ok) {
        const retryAfterMs = parseRetryAfterHeader(response.headers?.get('Retry-After'));
        throw new ProviderError({
          provider: 'wechat',
          code: 'WECHAT_UNAVAILABLE',
          statusCode: 502,
          message: `Wechat HTTP error: ${response.status}`,
          retryable: response.status >= 500 || response.status === 429,
          retryAfterMs
        });
      }

      const data = (await response.json()) as {
        openid?: string;
        unionid?: string;
        errcode?: number;
        errmsg?: string;
      };

      if (data.errcode && data.errcode !== 0) {
        if (data.errcode === 40029 || data.errcode === 40163) {
          throw new ProviderError({
            provider: 'wechat',
            code: 'AUTH_CODE_INVALID',
            statusCode: 400,
            message: 'Invalid wechat authorization code',
            retryable: false
          });
        }
        const isTransient = data.errcode === -1;
        throw new ProviderError({
          provider: 'wechat',
          code: 'WECHAT_UNAVAILABLE',
          statusCode: 502,
          message: `Wechat error: [${data.errcode}] ${data.errmsg ?? 'unknown'}`,
          retryable: isTransient
        });
      }

      if (!data.openid) {
        throw new ProviderError({
          provider: 'wechat',
          code: 'WECHAT_UNAVAILABLE',
          statusCode: 502,
          message: 'Missing openid in wechat response',
          retryable: false
        });
      }

      return {
        openid: data.openid,
        unionid: data.unionid ?? null
      };
    }, this.config.retryOptions);
  }
}
