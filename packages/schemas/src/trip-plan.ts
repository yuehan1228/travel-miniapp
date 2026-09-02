import { Type, type Static } from '@sinclair/typebox';
import { DateStringSchema, GeoPointSchema, TimeStringSchema } from './common.js';
import { DestinationSchema, type Destination } from './poi.js';
import { RouteLegSchema, type RouteLeg } from './route.js';
import {
  TravelPaceSchema,
  UserPreferenceSchema,
  type TravelPace,
  type UserPreference
} from './trip-input.js';
import { WeatherInfoSchema, type WeatherInfo } from './weather.js';

export const TRIP_ITEM_TYPES = [
  'attraction',
  'food',
  'transport',
  'accommodation',
  'rest'
] as const;

export const TripItemTypeSchema = Type.Union([
  Type.Literal('attraction'),
  Type.Literal('food'),
  Type.Literal('transport'),
  Type.Literal('accommodation'),
  Type.Literal('rest')
]);

export const COST_BASIS_VALUES = [
  'provider',
  'user_input',
  'model_estimate',
  'unknown'
] as const;

export const CostBasisSchema = Type.Union([
  Type.Literal('provider'),
  Type.Literal('user_input'),
  Type.Literal('model_estimate'),
  Type.Literal('unknown')
]);

export const BUSINESS_HOURS_STATUSES = [
  'verified',
  'unknown',
  'conflict'
] as const;

export const BusinessHoursStatusSchema = Type.Union([
  Type.Literal('verified'),
  Type.Literal('unknown'),
  Type.Literal('conflict')
]);

export const BUDGET_TIERS = [
  'economy',
  'comfort',
  'luxury',
  'unspecified'
] as const;

export const BudgetTierSchema = Type.Union([
  Type.Literal('economy'),
  Type.Literal('comfort'),
  Type.Literal('luxury'),
  Type.Literal('unspecified')
]);

export const AccommodationSuggestionSchema = Type.Object({
  areaName: Type.String({ minLength: 1 }),
  anchorPoi: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  location: Type.Optional(Type.Union([GeoPointSchema, Type.Null()])),
  targetCrowd: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  transportNote: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  budgetTier: Type.Optional(Type.Union([BudgetTierSchema, Type.Null()])),
  recommendedReason: Type.String({ minLength: 1 })
}, { additionalProperties: false });

export const BudgetCategoryItemSchema = Type.Object({
  category: Type.String({ minLength: 1 }),
  estimatedCostCny: Type.Number({ minimum: 0 }),
  description: Type.Optional(Type.Union([Type.String(), Type.Null()]))
}, { additionalProperties: false });

export const BudgetSummarySchema = Type.Object({
  totalEstimatedCny: Type.Number({ minimum: 0 }),
  currency: Type.Literal('CNY'),
  perPersonEstimatedCny: Type.Optional(Type.Union([Type.Number({ minimum: 0 }), Type.Null()])),
  categories: Type.Array(BudgetCategoryItemSchema),
  notes: Type.Optional(Type.Union([Type.Array(Type.String()), Type.Null()]))
}, { additionalProperties: false });

export const TransportationSuggestionSchema = Type.Object({
  type: Type.String({ minLength: 1 }),
  title: Type.String({ minLength: 1 }),
  description: Type.String({ minLength: 1 }),
  tips: Type.Optional(Type.Union([Type.Array(Type.String()), Type.Null()]))
}, { additionalProperties: false });

export const DATA_NOTICE_TYPES = [
  'weather_climate_reference',
  'weather_unavailable',
  'route_estimated_distance_only',
  'business_hours_unverified',
  'poi_data_stale',
  'other'
] as const;

export const DataNoticeTypeSchema = Type.Union([
  Type.Literal('weather_climate_reference'),
  Type.Literal('weather_unavailable'),
  Type.Literal('route_estimated_distance_only'),
  Type.Literal('business_hours_unverified'),
  Type.Literal('poi_data_stale'),
  Type.Literal('other')
]);

export const DataNoticeSchema = Type.Object({
  type: DataNoticeTypeSchema,
  title: Type.String({ minLength: 1 }),
  message: Type.String({ minLength: 1 }),
  affectedDates: Type.Optional(Type.Union([Type.Array(DateStringSchema), Type.Null()])),
  itemClientIds: Type.Optional(Type.Union([Type.Array(Type.String()), Type.Null()]))
}, { additionalProperties: false });

export const TripItemSchema = Type.Object({
  clientId: Type.String({ minLength: 1 }),
  type: TripItemTypeSchema,
  poiId: Type.Optional(Type.Union([Type.String({ minLength: 1 }), Type.Null()])),
  name: Type.String({ minLength: 1 }),
  startTime: TimeStringSchema,
  endTime: TimeStringSchema,
  description: Type.String(),
  recommendationReason: Type.String({ minLength: 1 }),
  address: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  location: Type.Optional(Type.Union([GeoPointSchema, Type.Null()])),
  estimatedCostCny: Type.Optional(Type.Union([Type.Number({ minimum: 0 }), Type.Null()])),
  costBasis: CostBasisSchema,
  businessHoursStatus: BusinessHoursStatusSchema,
  transportToNext: Type.Optional(Type.Union([RouteLegSchema, Type.Null()])),
  tips: Type.Array(Type.String())
}, { additionalProperties: false });

export const TripDaySchema = Type.Object({
  date: DateStringSchema,
  dayIndex: Type.Integer({ minimum: 1 }),
  weatherDate: DateStringSchema,
  summary: Type.String({ minLength: 1 }),
  items: Type.Array(TripItemSchema)
}, { additionalProperties: false });

export const TripPlanSchema = Type.Object({
  schemaVersion: Type.Literal(1),
  destination: DestinationSchema,
  startDate: DateStringSchema,
  endDate: DateStringSchema,
  peopleCount: Type.Integer({ minimum: 1, maximum: 20 }),
  preferences: Type.Array(UserPreferenceSchema),
  pace: TravelPaceSchema,
  weather: Type.Array(WeatherInfoSchema),
  accommodation: Type.Array(AccommodationSuggestionSchema),
  days: Type.Array(TripDaySchema),
  budget: BudgetSummarySchema,
  transportation: Type.Array(TransportationSuggestionSchema),
  tips: Type.Array(Type.String()),
  dataNotices: Type.Array(DataNoticeSchema)
}, { additionalProperties: false });

export type TripItemType = Static<typeof TripItemTypeSchema>;
export type CostBasis = Static<typeof CostBasisSchema>;
export type BusinessHoursStatus = Static<typeof BusinessHoursStatusSchema>;
export type BudgetTier = Static<typeof BudgetTierSchema>;
export type AccommodationSuggestion = Static<typeof AccommodationSuggestionSchema>;
export type BudgetCategoryItem = Static<typeof BudgetCategoryItemSchema>;
export type BudgetSummary = Static<typeof BudgetSummarySchema>;
export type TransportationSuggestion = Static<typeof TransportationSuggestionSchema>;
export type DataNoticeType = Static<typeof DataNoticeTypeSchema>;
export type DataNotice = Static<typeof DataNoticeSchema>;
export type TripItem = Static<typeof TripItemSchema>;
export type TripDay = Static<typeof TripDaySchema>;
export type TripPlan = Static<typeof TripPlanSchema>;
