import { AppError } from '../../errors.js';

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

    try {
      const response = await fetch(url.toString(), {
        method: 'GET',
        signal: AbortSignal.timeout(this.config.timeoutMs ?? 5_000)
      });

      if (!response.ok) {
        throw new AppError('WECHAT_UNAVAILABLE', 502, `Wechat HTTP error: ${response.status}`);
      }

      const data = (await response.json()) as {
        openid?: string;
        unionid?: string;
        errcode?: number;
        errmsg?: string;
      };

      if (data.errcode && data.errcode !== 0) {
        if (data.errcode === 40029 || data.errcode === 40163) {
          throw new AppError('AUTH_CODE_INVALID', 400, 'Invalid wechat authorization code');
        }
        throw new AppError('WECHAT_UNAVAILABLE', 502, `Wechat error: [${data.errcode}] ${data.errmsg ?? 'unknown'}`);
      }

      if (!data.openid) {
        throw new AppError('WECHAT_UNAVAILABLE', 502, 'Missing openid in wechat response');
      }

      return {
        openid: data.openid,
        unionid: data.unionid ?? null
      };
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      throw new AppError('WECHAT_UNAVAILABLE', 502, 'Wechat service unavailable');
    }
  }
}

