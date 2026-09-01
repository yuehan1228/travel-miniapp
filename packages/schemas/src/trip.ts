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
import { TripItemSchema, TripPlanSchema, type TripItem, type TripPlan } from './trip-plan.js';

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
  isFavorite: Type.Optional(Type.Boolean()),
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
  shareToken: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  isOwner: Type.Optional(Type.Boolean()),
  status: TripStatusSchema,
  currentVersion: Type.Integer(),
  isFavorite: Type.Optional(Type.Boolean()),
  createdAt: Type.String(),
  updatedAt: Type.String(),
  planSnapshot: Type.Optional(Type.Union([TripPlanSchema, Type.Null()]))
}, { additionalProperties: false });

export const TripIdParamsSchema = Type.Object({
  id: Type.String({ minLength: 1 })
}, { additionalProperties: false });

export const GetTripDetailQuerySchema = Type.Object({
  shareToken: Type.Optional(Type.String({ minLength: 1, maxLength: 64 }))
}, { additionalProperties: false });

export const ShareTripResponseDataSchema = Type.Object({
  shareToken: Type.String({ minLength: 1, maxLength: 64 }),
  shareTitle: Type.String({ minLength: 1 }),
  sharePath: Type.String({ minLength: 1 })
}, { additionalProperties: false });

export const ListTripsQuerySchema = Type.Object({
  cursor: Type.Optional(Type.String()),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 })),
  favorite: Type.Optional(Type.Union([Type.Boolean(), Type.Literal('true'), Type.Literal('false')]))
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

export const TripVersionSummarySchema = Type.Object({
  id: Type.String({ minLength: 1 }),
  tripId: Type.String({ minLength: 1 }),
  version: Type.Integer({ minimum: 1 }),
  sourceVersion: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
  changeType: Type.Union([
    Type.Literal('initial'),
    Type.Literal('regenerate_day'),
    Type.Literal('replace_item'),
    Type.Literal('adjust')
  ]),
  promptVersion: Type.String(),
  createdAt: Type.String()
}, { additionalProperties: false });

export const TripVersionListResponseDataSchema = Type.Object({
  items: Type.Array(TripVersionSummarySchema)
}, { additionalProperties: false });

export const TripVersionDetailSchema = Type.Object({
  id: Type.String({ minLength: 1 }),
  tripId: Type.String({ minLength: 1 }),
  version: Type.Integer({ minimum: 1 }),
  sourceVersion: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
  changeType: Type.Union([
    Type.Literal('initial'),
    Type.Literal('regenerate_day'),
    Type.Literal('replace_item'),
    Type.Literal('adjust')
  ]),
  promptVersion: Type.String(),
  planSnapshot: TripPlanSchema,
  requestSnapshot: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
  createdAt: Type.String()
}, { additionalProperties: false });

export const TripVersionParamsSchema = Type.Object({
  id: Type.String({ minLength: 1 }),
  version: Type.Integer({ minimum: 1 })
}, { additionalProperties: false });

export const RegenerateDayInputSchema = Type.Object({
  dayIndex: Type.Integer({ minimum: 1 }),
  expectedCurrentVersion: Type.Optional(Type.Integer({ minimum: 1 })),
  additionalRequirements: Type.Optional(Type.String({ maxLength: 500 }))
}, { additionalProperties: false });

export const RegenerateDayResponseDataSchema = Type.Object({
  tripId: Type.String({ minLength: 1 }),
  version: Type.Integer({ minimum: 1 }),
  planSnapshot: TripPlanSchema
}, { additionalProperties: false });

export const ReplaceItemInputSchema = Type.Object({
  dayIndex: Type.Integer({ minimum: 1 }),
  itemClientId: Type.String({ minLength: 1 }),
  expectedCurrentVersion: Type.Optional(Type.Integer({ minimum: 1 })),
  preferenceOrRequirement: Type.Optional(Type.String({ maxLength: 500 }))
}, { additionalProperties: false });

export const ReplaceItemResponseDataSchema = Type.Object({
  tripId: Type.String({ minLength: 1 }),
  version: Type.Integer({ minimum: 1 }),
  planSnapshot: TripPlanSchema,
  replacedItem: TripItemSchema
}, { additionalProperties: false });

export const AdjustTripInputSchema = Type.Object({
  instruction: Type.String({ minLength: 1, maxLength: 500 }),
  expectedCurrentVersion: Type.Optional(Type.Integer({ minimum: 1 })),
  targetDayIndex: Type.Optional(Type.Integer({ minimum: 1 }))
}, { additionalProperties: false });

export const AdjustTripResponseDataSchema = Type.Object({
  tripId: Type.String({ minLength: 1 }),
  version: Type.Integer({ minimum: 1 }),
  planSnapshot: TripPlanSchema,
  appliedAction: Type.Union([
    Type.Literal('regenerate_day'),
    Type.Literal('replace_item'),
    Type.Literal('optimize_day')
  ]),
  summary: Type.String({ minLength: 1 })
}, { additionalProperties: false });

export const RefreshWeatherInputSchema = Type.Object({
  expectedCurrentVersion: Type.Optional(Type.Integer({ minimum: 1 }))
}, { additionalProperties: false });

export const RefreshWeatherResponseDataSchema = Type.Object({
  tripId: Type.String({ minLength: 1 }),
  version: Type.Integer({ minimum: 1 }),
  planSnapshot: TripPlanSchema,
  refreshed: Type.Boolean(),
  weatherUpdatedCount: Type.Integer({ minimum: 0 }),
  notice: Type.String()
}, { additionalProperties: false });

export type TripStatus = Static<typeof TripStatusSchema>;
export type TripSummary = Static<typeof TripSummarySchema>;
export type TripListResponseData = Static<typeof TripListResponseDataSchema>;
export type TripDetail = Static<typeof TripDetailSchema>;
export type TripIdParams = Static<typeof TripIdParamsSchema>;
export type GetTripDetailQuery = Static<typeof GetTripDetailQuerySchema>;
export type ShareTripResponseData = Static<typeof ShareTripResponseDataSchema>;
export type ListTripsQuery = Static<typeof ListTripsQuerySchema>;
export type GenerationJobStatus = Static<typeof GenerationJobStatusSchema>;
export type GenerationStage = Static<typeof GenerationStageSchema>;
export type GenerationStatus = Static<typeof GenerationStatusSchema>;
export type GenerateTripResponseData = Static<typeof GenerateTripResponseDataSchema>;
export type TripVersionSummary = Static<typeof TripVersionSummarySchema>;
export type TripVersionListResponseData = Static<typeof TripVersionListResponseDataSchema>;
export type TripVersionDetail = Static<typeof TripVersionDetailSchema>;
export type TripVersionParams = Static<typeof TripVersionParamsSchema>;
export type RegenerateDayInput = Static<typeof RegenerateDayInputSchema>;
export type RegenerateDayResponseData = Static<typeof RegenerateDayResponseDataSchema>;
export type ReplaceItemInput = Static<typeof ReplaceItemInputSchema>;
export type ReplaceItemResponseData = Static<typeof ReplaceItemResponseDataSchema>;
export type AdjustTripInput = Static<typeof AdjustTripInputSchema>;
export type AdjustTripResponseData = Static<typeof AdjustTripResponseDataSchema>;
export type RefreshWeatherInput = Static<typeof RefreshWeatherInputSchema>;
export type RefreshWeatherResponseData = Static<typeof RefreshWeatherResponseDataSchema>;
