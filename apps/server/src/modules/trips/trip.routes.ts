import type { FastifyPluginAsync, onRequestHookHandler } from 'fastify';
import {
  ApiSuccessSchema,
  CreateTripInputSchema,
  GetTripDetailQuerySchema,
  ListTripsQuerySchema,
  ShareTripResponseDataSchema,
  TripDetailSchema,
  TripIdParamsSchema,
  TripListResponseDataSchema,
  TripSummarySchema,
  TripVersionDetailSchema,
  TripVersionListResponseDataSchema,
  TripVersionParamsSchema,
  type CreateTripInput,
  type GetTripDetailQuery,
  type ListTripsQuery,
  type ShareTripResponseData,
  type TripIdParams,
  type TripVersionParams
} from '@travel-miniapp/schemas';
import type { TripService } from './trip.service.js';
import { TripVersionService } from './trip-version.service.js';

export interface TripRoutesOptions {
  tripService: TripService;
  tripVersionService?: TripVersionService;
  authHook: onRequestHookHandler;
  optionalAuthHook?: onRequestHookHandler;
}

export const tripRoutes: FastifyPluginAsync<TripRoutesOptions> = async (
  app,
  options
) => {
  const { tripService, authHook } = options;
  const optionalAuthHook = options.optionalAuthHook ?? authHook;
  const tripVersionService = options.tripVersionService ?? new TripVersionService((tripService as any).db);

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

  app.get<{ Params: TripIdParams; Querystring: GetTripDetailQuery }>(
    '/trips/:id',
    {
      onRequest: [optionalAuthHook],
      schema: {
        params: TripIdParamsSchema,
        querystring: GetTripDetailQuerySchema,
        response: {
          200: ApiSuccessSchema(TripDetailSchema)
        }
      }
    },
    async (req) => {
      const trip = await tripService.getTripDetail(req.user?.id, req.params.id, req.query?.shareToken);
      return {
        data: trip,
        requestId: req.id
      };
    }
  );

  app.post<{ Params: TripIdParams; Reply: { data: ShareTripResponseData; requestId: string } }>(
    '/trips/:id/share',
    {
      onRequest: [authHook],
      schema: {
        params: TripIdParamsSchema,
        response: {
          200: ApiSuccessSchema(ShareTripResponseDataSchema)
        }
      }
    },
    async (req) => {
      const result = await tripService.createShareToken(req.user!.id, req.params.id);
      return {
        data: result,
        requestId: req.id
      };
    }
  );

  app.delete<{ Params: TripIdParams }>(
    '/trips/:id/share',
    {
      onRequest: [authHook],
      schema: {
        params: TripIdParamsSchema
      }
    },
    async (req, reply) => {
      await tripService.revokeShareToken(req.user!.id, req.params.id);
      return reply.status(204).send();
    }
  );

  app.get<{ Params: TripIdParams }>(
    '/trips/:id/versions',
    {
      onRequest: [authHook],
      schema: {
        params: TripIdParamsSchema,
        response: {
          200: ApiSuccessSchema(TripVersionListResponseDataSchema)
        }
      }
    },
    async (req) => {
      const items = await tripVersionService.listVersions(req.user!.id, req.params.id);
      return {
        data: { items },
        requestId: req.id
      };
    }
  );

  app.get<{ Params: TripVersionParams }>(
    '/trips/:id/versions/:version',
    {
      onRequest: [authHook],
      schema: {
        params: TripVersionParamsSchema,
        response: {
          200: ApiSuccessSchema(TripVersionDetailSchema)
        }
      }
    },
    async (req) => {
      const versionNumber = Number(req.params.version);
      const detail = await tripVersionService.getVersion(req.user!.id, req.params.id, versionNumber);
      return {
        data: detail,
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

