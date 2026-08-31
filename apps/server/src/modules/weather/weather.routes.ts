import type { FastifyPluginAsync, onRequestHookHandler } from 'fastify';
import {
  ApiSuccessSchema,
  GetWeatherQuerySchema,
  WeatherListResponseDataSchema,
  type GetWeatherQuery
} from '@travel-miniapp/schemas';
import type { WeatherService } from './weather.service.js';

export interface WeatherRoutesOptions {
  weatherService: WeatherService;
  authHook: onRequestHookHandler;
}

export const weatherRoutes: FastifyPluginAsync<WeatherRoutesOptions> = async (
  app,
  options
) => {
  const { weatherService, authHook } = options;

  app.get<{ Querystring: GetWeatherQuery }>(
    '/weather',
    {
      onRequest: [authHook],
      schema: {
        querystring: GetWeatherQuerySchema,
        response: {
          200: ApiSuccessSchema(WeatherListResponseDataSchema)
        }
      }
    },
    async (req) => {
      const items = await weatherService.getWeatherByDestination(req.query);
      return {
        data: { items },
        requestId: req.id
      };
    }
  );
};

