import type { FastifyPluginAsync, onRequestHookHandler } from 'fastify';
import {
  ApiSuccessSchema,
  SetFavoriteInputSchema,
  SetFavoriteResponseDataSchema,
  TripIdParamsSchema,
  type SetFavoriteInput,
  type TripIdParams
} from '@travel-miniapp/schemas';
import type { FavoriteService } from './favorite.service.js';

export interface FavoriteRoutesOptions {
  favoriteService: FavoriteService;
  authHook: onRequestHookHandler;
}

export const favoriteRoutes: FastifyPluginAsync<FavoriteRoutesOptions> = async (
  app,
  options
) => {
  const { favoriteService, authHook } = options;

  app.post<{ Params: TripIdParams; Body: SetFavoriteInput }>(
    '/trips/:id/favorite',
    {
      onRequest: [authHook],
      schema: {
        params: TripIdParamsSchema,
        body: SetFavoriteInputSchema,
        response: {
          200: ApiSuccessSchema(SetFavoriteResponseDataSchema)
        }
      }
    },
    async (req) => {
      const result = await favoriteService.setFavorite(
        req.user!.id,
        req.params.id,
        req.body.favorite
      );
      return {
        data: result,
        requestId: req.id
      };
    }
  );
};

