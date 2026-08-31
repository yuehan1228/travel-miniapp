import type { FastifyPluginAsync, onRequestHookHandler } from 'fastify';
import {
  ApiSuccessSchema,
  GenerateTripResponseDataSchema,
  GenerationStatusSchema,
  TripIdParamsSchema,
  type GenerateTripResponseData,
  type GenerationStatus,
  type TripIdParams
} from '@travel-miniapp/schemas';
import type { TripService } from './trip.service.js';

export interface GenerationRoutesOptions {
  tripService: TripService;
  authHook: onRequestHookHandler;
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
};

