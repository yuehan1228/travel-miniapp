import { Type, type Static } from '@sinclair/typebox';
import { DateStringSchema, GeoPointSchema } from './common.js';
import {
  CreateTripInputSchema,
  TravelPaceSchema,
  TransportPreferenceSchema,
  UserPreferenceSchema,
  type CreateTripInput,
  type TravelPace,
  type TransportPreference,
  type UserPreference
} from './trip-input.js';
import { TripPlanSchema, type TripPlan } from './trip-plan.js';

export const TripStatusSchema = Type.Union([
  Type.Literal('draft'),
  Type.Literal('queued'),
  Type.Literal('generating'),
  Type.Literal('ready'),
  Type.Literal('failed')
]);

export const TripSummarySchema = Type.Object({
  id: Type.String({ minLength: 1 }),
  destinationName: Type.String(),
  destinationAdcode: Type.String(),
  destinationCityCode: Type.String(),
  destinationLocation: GeoPointSchema,
  startDate: DateStringSchema,
  endDate: DateStringSchema,
  peopleCount: Type.Integer(),
  departureCity: Type.Union([Type.String(), Type.Null()]),
  budgetTotal: Type.Union([Type.Number(), Type.Null()]),
  preferences: Type.Array(UserPreferenceSchema),
  pace: TravelPaceSchema,
  transportPreference: TransportPreferenceSchema,
  additionalRequirements: Type.Union([Type.String(), Type.Null()]),
  status: TripStatusSchema,
  currentVersion: Type.Integer(),
  createdAt: Type.String(),
  updatedAt: Type.String()
}, { additionalProperties: false });

export const TripListResponseDataSchema = Type.Object({
  items: Type.Array(TripSummarySchema),
  nextCursor: Type.Union([Type.String(), Type.Null()])
}, { additionalProperties: false });

export const TripDetailSchema = Type.Object({
  id: Type.String({ minLength: 1 }),
  destinationName: Type.String(),
  destinationAdcode: Type.String(),
  destinationCityCode: Type.String(),
  destinationLocation: GeoPointSchema,
  startDate: DateStringSchema,
  endDate: DateStringSchema,
  peopleCount: Type.Integer(),
  departureCity: Type.Union([Type.String(), Type.Null()]),
  budgetTotal: Type.Union([Type.Number(), Type.Null()]),
  preferences: Type.Array(UserPreferenceSchema),
  pace: TravelPaceSchema,
  transportPreference: TransportPreferenceSchema,
  additionalRequirements: Type.Union([Type.String(), Type.Null()]),
  status: TripStatusSchema,
  currentVersion: Type.Integer(),
  createdAt: Type.String(),
  updatedAt: Type.String(),
  planSnapshot: Type.Optional(Type.Union([TripPlanSchema, Type.Null()]))
}, { additionalProperties: false });

export const TripIdParamsSchema = Type.Object({
  id: Type.String({ minLength: 1 })
}, { additionalProperties: false });

export const ListTripsQuerySchema = Type.Object({
  cursor: Type.Optional(Type.String()),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 }))
}, { additionalProperties: false });

export const GenerationJobStatusSchema = Type.Union([
  Type.Literal('queued'),
  Type.Literal('running'),
  Type.Literal('succeeded'),
  Type.Literal('failed')
]);

export const GenerationStageSchema = Type.Union([
  Type.Literal('queued'),
  Type.Literal('parsing_requirements'),
  Type.Literal('fetching_weather'),
  Type.Literal('searching_pois'),
  Type.Literal('planning_routes'),
  Type.Literal('generating_plan'),
  Type.Literal('validating_saving'),
  Type.Literal('succeeded'),
  Type.Literal('failed')
]);

export const GenerationStatusSchema = Type.Object({
  jobId: Type.String({ minLength: 1 }),
  tripId: Type.String({ minLength: 1 }),
  status: GenerationJobStatusSchema,
  stage: GenerationStageSchema,
  progress: Type.Integer({ minimum: 0, maximum: 100 }),
  retryable: Type.Boolean(),
  errorCode: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  errorMessage: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  createdAt: Type.String(),
  updatedAt: Type.String()
}, { additionalProperties: false });

export const GenerateTripResponseDataSchema = Type.Object({
  jobId: Type.String({ minLength: 1 }),
  status: GenerationJobStatusSchema
}, { additionalProperties: false });

export type TripStatus = Static<typeof TripStatusSchema>;
export type TripSummary = Static<typeof TripSummarySchema>;
export type TripListResponseData = Static<typeof TripListResponseDataSchema>;
export type TripDetail = Static<typeof TripDetailSchema>;
export type TripIdParams = Static<typeof TripIdParamsSchema>;
export type ListTripsQuery = Static<typeof ListTripsQuerySchema>;
export type GenerationJobStatus = Static<typeof GenerationJobStatusSchema>;
export type GenerationStage = Static<typeof GenerationStageSchema>;
export type GenerationStatus = Static<typeof GenerationStatusSchema>;
export type GenerateTripResponseData = Static<typeof GenerateTripResponseDataSchema>;


