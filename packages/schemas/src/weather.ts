import { Type, type Static } from '@sinclair/typebox';
import { DateStringSchema } from './common.js';

export const WeatherTypeSchema = Type.Union([
  Type.Literal('forecast'),
  Type.Literal('climate_reference'),
  Type.Literal('unavailable')
]);

export const WeatherInfoSchema = Type.Object({
  date: DateStringSchema,
  weatherType: WeatherTypeSchema,
  condition: Type.String({ minLength: 1 }),
  tempMinC: Type.Optional(Type.Union([Type.Number(), Type.Null()])),
  tempMaxC: Type.Optional(Type.Union([Type.Number(), Type.Null()])),
  precipitationMm: Type.Optional(Type.Union([Type.Number(), Type.Null()])),
  windScale: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  airQuality: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  sourceName: Type.Optional(Type.String({ minLength: 1 })),
  sourceUpdatedAt: Type.Optional(Type.String()),
  confidenceNote: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  tempRange: Type.Optional(Type.String())
}, { additionalProperties: false });

export const GetWeatherQuerySchema = Type.Object({
  destination: Type.String({ minLength: 1, maxLength: 50 }),
  startDate: DateStringSchema,
  endDate: DateStringSchema
}, { additionalProperties: false });

export const WeatherListResponseDataSchema = Type.Object({
  items: Type.Array(WeatherInfoSchema)
}, { additionalProperties: false });

export type WeatherType = Static<typeof WeatherTypeSchema>;
export type WeatherInfo = Static<typeof WeatherInfoSchema>;
export type GetWeatherQuery = Static<typeof GetWeatherQuerySchema>;
export type WeatherListResponseData = Static<typeof WeatherListResponseDataSchema>;

