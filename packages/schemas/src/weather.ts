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
  tempMinC: Type.Union([Type.Number(), Type.Null()]),
  tempMaxC: Type.Union([Type.Number(), Type.Null()]),
  precipitationMm: Type.Union([Type.Number(), Type.Null()]),
  windScale: Type.Union([Type.String(), Type.Null()]),
  airQuality: Type.Union([Type.String(), Type.Null()]),
  sourceName: Type.String({ minLength: 1 }),
  sourceUpdatedAt: Type.String(),
  confidenceNote: Type.Union([Type.String(), Type.Null()])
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

