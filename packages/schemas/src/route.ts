import { Type, type Static } from '@sinclair/typebox';
import { GeoPointSchema } from './common.js';
import { TransportPreferenceSchema, type TransportPreference } from './trip-input.js';

export const TransportModeSchema = TransportPreferenceSchema;

export const RouteLegSourceSchema = Type.Union([
  Type.Literal('route_provider'),
  Type.Literal('estimated_distance_only')
]);

export const RouteLegSchema = Type.Object({
  mode: TransportModeSchema,
  durationMinutes: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
  distanceMeters: Type.Integer({ minimum: 0 }),
  source: RouteLegSourceSchema
}, { additionalProperties: false });

export const RouteInputSchema = Type.Object({
  origin: GeoPointSchema,
  destination: GeoPointSchema,
  mode: TransportModeSchema,
  cityCode: Type.String({ minLength: 1, maxLength: 20 })
}, { additionalProperties: false });

export type TransportMode = TransportPreference;
export type RouteLegSource = Static<typeof RouteLegSourceSchema>;
export type RouteLeg = Static<typeof RouteLegSchema>;
export type RouteInput = Static<typeof RouteInputSchema>;

