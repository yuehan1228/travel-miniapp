import { Type, type Static, type TSchema } from '@sinclair/typebox';

export const DateStringSchema = Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
export const TimeStringSchema = Type.String({ pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' });

export const GeoPointSchema = Type.Object({
  latitude: Type.Number({ minimum: -90, maximum: 90 }),
  longitude: Type.Number({ minimum: -180, maximum: 180 })
}, { additionalProperties: false });

export const ApiSuccessSchema = <T extends TSchema>(data: T) => Type.Object({
  data,
  requestId: Type.String({ minLength: 1 })
}, { additionalProperties: false });

export const ApiErrorSchema = Type.Object({
  error: Type.Object({
    code: Type.String({ minLength: 1 }),
    message: Type.String({ minLength: 1 }),
    details: Type.Optional(Type.Unknown())
  }, { additionalProperties: false }),
  requestId: Type.String({ minLength: 1 })
}, { additionalProperties: false });

export type DateString = Static<typeof DateStringSchema>;
export type TimeString = Static<typeof TimeStringSchema>;
export type GeoPoint = Static<typeof GeoPointSchema>;
export type ApiError = Static<typeof ApiErrorSchema>;
