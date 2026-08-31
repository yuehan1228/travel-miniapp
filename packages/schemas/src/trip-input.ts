import { Type, type Static } from '@sinclair/typebox';
import { DateStringSchema } from './common.js';

export const USER_PREFERENCES = [
  'food',
  'culture',
  'nature',
  'history',
  'family',
  'shopping',
  'nightlife',
  'photography',
  'relaxation'
] as const;

export const TRAVEL_PACES = ['relaxed', 'normal', 'intensive'] as const;
export const TRANSPORT_PREFERENCES = ['public_transit', 'taxi', 'driving', 'walk_transit'] as const;

export const UserPreferenceSchema = Type.Union([
  Type.Literal('food'),
  Type.Literal('culture'),
  Type.Literal('nature'),
  Type.Literal('history'),
  Type.Literal('family'),
  Type.Literal('shopping'),
  Type.Literal('nightlife'),
  Type.Literal('photography'),
  Type.Literal('relaxation')
]);

export const TravelPaceSchema = Type.Union([
  Type.Literal('relaxed'),
  Type.Literal('normal'),
  Type.Literal('intensive')
]);

export const TransportPreferenceSchema = Type.Union([
  Type.Literal('public_transit'),
  Type.Literal('taxi'),
  Type.Literal('driving'),
  Type.Literal('walk_transit')
]);

export const CreateTripInputSchema = Type.Object({
  destination: Type.String({ minLength: 1, maxLength: 50 }),
  startDate: DateStringSchema,
  endDate: DateStringSchema,
  peopleCount: Type.Integer({ minimum: 1, maximum: 20 }),
  departureCity: Type.Optional(Type.String({ minLength: 1, maxLength: 50 })),
  budget: Type.Optional(Type.Number({ minimum: 0, maximum: 1_000_000, multipleOf: 0.01 })),
  preferences: Type.Array(UserPreferenceSchema, { minItems: 0, maxItems: 15, uniqueItems: true }),
  pace: TravelPaceSchema,
  transportPreference: TransportPreferenceSchema,
  additionalRequirements: Type.Optional(Type.String({ maxLength: 500 }))
}, { additionalProperties: false });

export type UserPreference = Static<typeof UserPreferenceSchema>;
export type TravelPace = Static<typeof TravelPaceSchema>;
export type TransportPreference = Static<typeof TransportPreferenceSchema>;
export type CreateTripInput = Static<typeof CreateTripInputSchema>;
