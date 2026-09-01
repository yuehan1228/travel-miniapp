import type { FastifyPluginAsync, onRequestHookHandler } from 'fastify';
import {
  AdjustTripInputSchema,
  AdjustTripResponseDataSchema,
  ApiSuccessSchema,
  GenerateTripResponseDataSchema,
  GenerationStatusSchema,
  RefreshWeatherInputSchema,
  RefreshWeatherResponseDataSchema,
  RegenerateDayInputSchema,
  RegenerateDayResponseDataSchema,
  ReplaceItemInputSchema,
  ReplaceItemResponseDataSchema,
  TripIdParamsSchema,
  type AdjustTripInput,
  type AdjustTripResponseData,
  type GenerateTripResponseData,
  type GenerationStatus,
  type RefreshWeatherInput,
  type RefreshWeatherResponseData,
  type RegenerateDayInput,
  type RegenerateDayResponseData,
  type ReplaceItemInput,
  type ReplaceItemResponseData,
  type TripIdParams
} from '@travel-miniapp/schemas';
import type { TripService } from './trip.service.js';
import type { LLMProvider } from '../../providers/llm/index.js';
import { StubMapProvider, type MapProvider } from '../../providers/map/map-provider.js';
import type { RouteProvider } from '../../providers/route/route-provider.js';
import type { WeatherService } from '../weather/weather.service.js';
import { AppError } from '../../errors.js';

export interface GenerationRoutesOptions {
  tripService: TripService;
  authHook: onRequestHookHandler;
  llmProvider?: LLMProvider;
  mapProvider?: MapProvider;
  weatherService?: WeatherService;
  routeProvider?: RouteProvider;
}

export const generationRoutes: FastifyPluginAsync<GenerationRoutesOptions> = async (
  app,
  options
) => {
  const { tripService, authHook } = options;

  app.post<{
    Params: TripIdParams;
    Reply: { data: GenerateTripResponseData; requestId: string };
  }>(
    '/trips/:id/generate',
    {
      onRequest: [authHook],
      schema: {
        params: TripIdParamsSchema,
        response: {
          202: ApiSuccessSchema(GenerateTripResponseDataSchema)
        }
      }
    },
    async (req, reply) => {
      const result = await tripService.createGenerationJob(req.user!.id, req.params.id);
      return reply.status(202).send({
        data: result,
        requestId: req.id
      });
    }
  );

  app.get<{
    Params: TripIdParams;
    Reply: { data: GenerationStatus; requestId: string };
  }>(
    '/trips/:id/generation-status',
    {
      onRequest: [authHook],
      schema: {
        params: TripIdParamsSchema,
        response: {
          200: ApiSuccessSchema(GenerationStatusSchema)
        }
      }
    },
    async (req) => {
      const status = await tripService.getGenerationStatus(req.user!.id, req.params.id);
      return {
        data: status,
        requestId: req.id
      };
    }
  );

  app.post<{
    Params: TripIdParams;
    Body: RegenerateDayInput;
    Reply: { data: RegenerateDayResponseData; requestId: string };
  }>(
    '/trips/:id/regenerate-day',
    {
      onRequest: [authHook],
      schema: {
        params: TripIdParamsSchema,
        body: RegenerateDayInputSchema,
        response: {
          200: ApiSuccessSchema(RegenerateDayResponseDataSchema)
        }
      }
    },
    async (req) => {
      if (!options.llmProvider) {
        throw new AppError('SERVICE_UNAVAILABLE', 503, 'LLM Provider is not configured');
      }
      const mapProvider = options.mapProvider ?? new StubMapProvider();
      const result = await tripService.regenerateDay(
        req.user!.id,
        req.params.id,
        req.body,
        {
          llmProvider: options.llmProvider,
          mapProvider,
          weatherService: options.weatherService,
          routeProvider: options.routeProvider
        }
      );
      return {
        data: result,
        requestId: req.id
      };
    }
  );

  app.post<{
    Params: TripIdParams;
    Body: ReplaceItemInput;
    Reply: { data: ReplaceItemResponseData; requestId: string };
  }>(
    '/trips/:id/replace-item',
    {
      onRequest: [authHook],
      schema: {
        params: TripIdParamsSchema,
        body: ReplaceItemInputSchema,
        response: {
          200: ApiSuccessSchema(ReplaceItemResponseDataSchema)
        }
      }
    },
    async (req) => {
      if (!options.llmProvider) {
        throw new AppError('SERVICE_UNAVAILABLE', 503, 'LLM Provider is not configured');
      }
      const mapProvider = options.mapProvider ?? new StubMapProvider();
      const result = await tripService.replaceItem(
        req.user!.id,
        req.params.id,
        req.body,
        {
          llmProvider: options.llmProvider,
          mapProvider,
          weatherService: options.weatherService,
          routeProvider: options.routeProvider
        }
      );
      return {
        data: result,
        requestId: req.id
      };
    }
  );

  app.post<{
    Params: TripIdParams;
    Body: AdjustTripInput;
    Reply: { data: AdjustTripResponseData; requestId: string };
  }>(
    '/trips/:id/adjust',
    {
      onRequest: [authHook],
      schema: {
        params: TripIdParamsSchema,
        body: AdjustTripInputSchema,
        response: {
          200: ApiSuccessSchema(AdjustTripResponseDataSchema)
        }
      }
    },
    async (req) => {
      if (!options.llmProvider) {
        throw new AppError('SERVICE_UNAVAILABLE', 503, 'LLM Provider is not configured');
      }
      const mapProvider = options.mapProvider ?? new StubMapProvider();
      const result = await tripService.adjustTrip(
        req.user!.id,
        req.params.id,
        req.body,
        {
          llmProvider: options.llmProvider,
          mapProvider,
          weatherService: options.weatherService,
          routeProvider: options.routeProvider
        }
      );
      return {
        data: result,
        requestId: req.id
      };
    }
  );

  app.post<{
    Params: TripIdParams;
    Body: RefreshWeatherInput;
    Reply: { data: RefreshWeatherResponseData; requestId: string };
  }>(
    '/trips/:id/refresh-weather',
    {
      onRequest: [authHook],
      schema: {
        params: TripIdParamsSchema,
        body: RefreshWeatherInputSchema,
        response: {
          200: ApiSuccessSchema(RefreshWeatherResponseDataSchema)
        }
      }
    },
    async (req) => {
      if (!options.weatherService) {
        throw new AppError('SERVICE_UNAVAILABLE', 503, 'Weather Service is not configured');
      }
      const result = await tripService.refreshWeather(
        req.user!.id,
        req.params.id,
        req.body,
        {
          weatherService: options.weatherService
        }
      );
      return {
        data: result,
        requestId: req.id
      };
    }
  );
};
