import type { DatabaseClient } from '../../db/client.js';
import type { WechatProvider } from '../../providers/wechat/wechat.provider.js';
import { signJwt } from './jwt.js';
import { upsertUserByOpenid } from './user.repository.js';
import type { WechatLoginResponseData } from '@travel-miniapp/schemas';

export interface AuthServiceConfig {
  jwtSecret: string;
  jwtExpiresInSeconds: number;
}

export class AuthService {
  constructor(
    private readonly db: DatabaseClient,
    private readonly wechatProvider: WechatProvider,
    private readonly config: AuthServiceConfig
  ) {}

  async loginWithWechat(code: string): Promise<WechatLoginResponseData> {
    const session = await this.wechatProvider.code2Session(code);
    const user = await upsertUserByOpenid(this.db, {
      openid: session.openid,
      unionid: session.unionid
    });

    const { token, expiresAt } = signJwt(
      { sub: user.id },
      this.config.jwtSecret,
      this.config.jwtExpiresInSeconds
    );

    return {
      token,
      expiresAt: expiresAt.toISOString(),
      user: {
        id: user.id,
        nickname: user.nickname,
        avatarUrl: user.avatarUrl
      }
    };
  }
}

