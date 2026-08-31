import type { FastifyPluginAsync } from 'fastify';
import {
  ApiSuccessSchema,
  WechatLoginInputSchema,
  WechatLoginResponseDataSchema,
  type WechatLoginInput
} from '@travel-miniapp/schemas';
import type { AuthService } from './auth.service.js';

export interface AuthRoutesOptions {
  authService: AuthService;
}

export const authRoutes: FastifyPluginAsync<AuthRoutesOptions> = async (app, options) => {
  const { authService } = options;

  app.post<{ Body: WechatLoginInput }>(
    '/wechat/login',
    {
      schema: {
        body: WechatLoginInputSchema,
        response: {
          200: ApiSuccessSchema(WechatLoginResponseDataSchema)
        }
      }
    },
    async (request) => {
      const data = await authService.loginWithWechat(request.body.code);
      return {
        data,
        requestId: request.id
      };
    }
  );
};

