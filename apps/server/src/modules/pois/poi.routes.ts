import type { FastifyPluginAsync, onRequestHookHandler } from 'fastify';
import {
  ApiSuccessSchema,
  PoiListResponseDataSchema,
  PoiSearchInputSchema,
  type PoiSearchInput
} from '@travel-miniapp/schemas';
import type { PoiService } from './poi.service.js';

export interface PoiRoutesOptions {
  poiService: PoiService;
  authHook: onRequestHookHandler;
}

export const poiRoutes: FastifyPluginAsync<PoiRoutesOptions> = async (
  app,
  options
) => {
  const { poiService, authHook } = options;

  app.get<{ Querystring: PoiSearchInput }>(
    '/pois/search',
    {
      onRequest: [authHook],
      schema: {
        querystring: PoiSearchInputSchema,
        response: {
          200: ApiSuccessSchema(PoiListResponseDataSchema)
        }
      }
    },
    async (req) => {
      const items = await poiService.searchPois(req.query);
      return {
        data: { items },
        requestId: req.id
      };
    }
  );
};

