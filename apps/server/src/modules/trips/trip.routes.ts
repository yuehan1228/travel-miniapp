import type { FastifyPluginAsync, onRequestHookHandler } from 'fastify';
import {
  ApiSuccessSchema,
  CreateTripInputSchema,
  ListTripsQuerySchema,
  TripDetailSchema,
  TripIdParamsSchema,
  TripListResponseDataSchema,
  TripSummarySchema,
  type CreateTripInput,
  type ListTripsQuery,
  type TripIdParams
} from '@travel-miniapp/schemas';
import type { TripService } from './trip.service.js';

export interface TripRoutesOptions {
  tripService: TripService;
  authHook: onRequestHookHandler;
}

export const tripRoutes: FastifyPluginAsync<TripRoutesOptions> = async (
  app,
  options
) => {
  const { tripService, authHook } = options;

  app.post<{ Body: CreateTripInput }>(
    '/trips',
    {
      onRequest: [authHook],
      schema: {
        body: CreateTripInputSchema,
        response: {
          201: ApiSuccessSchema(TripSummarySchema)
        }
      }
    },
    async (req, reply) => {
      const trip = await tripService.createDraft(req.user!.id, req.body);
      return reply.status(201).send({
        data: trip,
        requestId: req.id
      });
    }
  );

  app.get<{ Querystring: ListTripsQuery }>(
    '/trips',
    {
      onRequest: [authHook],
      schema: {
        querystring: ListTripsQuerySchema,
        response: {
          200: ApiSuccessSchema(TripListResponseDataSchema)
        }
      }
    },
    async (req) => {
      const result = await tripService.listTrips(req.user!.id, req.query);
      return {
        data: result,
        requestId: req.id
      };
    }
  );

  app.get<{ Params: TripIdParams }>(
    '/trips/:id',
    {
      onRequest: [authHook],
      schema: {
        params: TripIdParamsSchema,
        response: {
          200: ApiSuccessSchema(TripDetailSchema)
        }
      }
    },
    async (req) => {
      const trip = await tripService.getTripDetail(req.user!.id, req.params.id);
      return {
        data: trip,
        requestId: req.id
      };
    }
  );

  app.delete<{ Params: TripIdParams }>(
    '/trips/:id',
    {
      onRequest: [authHook],
      schema: {
        params: TripIdParamsSchema
      }
    },
    async (req, reply) => {
      await tripService.deleteTrip(req.user!.id, req.params.id);
      return reply.status(204).send();
    }
  );
};

