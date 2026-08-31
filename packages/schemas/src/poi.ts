import { Type, type Static } from '@sinclair/typebox';
import { GeoPointSchema } from './common.js';

export const POI_CATEGORIES = [
  'attraction',
  'museum',
  'park',
  'food',
  'shopping',
  'entertainment',
  'transport_hub',
  'landmark',
  'other'
] as const;

export const PoiCategorySchema = Type.Union([
  Type.Literal('attraction'),
  Type.Literal('museum'),
  Type.Literal('park'),
  Type.Literal('food'),
  Type.Literal('shopping'),
  Type.Literal('entertainment'),
  Type.Literal('transport_hub'),
  Type.Literal('landmark'),
  Type.Literal('other')
]);

export const DestinationSchema = Type.Object({
  name: Type.String({ minLength: 1, maxLength: 100 }),
  adcode: Type.String({ minLength: 1, maxLength: 20 }),
  cityCode: Type.String({ minLength: 1, maxLength: 20 }),
  location: GeoPointSchema
}, { additionalProperties: false });

export const PoiSchema = Type.Object({
  id: Type.Optional(Type.String({ format: 'uuid' })),
  provider: Type.String({ minLength: 1, maxLength: 32 }),
  providerPoiId: Type.String({ minLength: 1, maxLength: 64 }),
  cityAdcode: Type.String({ minLength: 1, maxLength: 20 }),
  cityName: Type.String({ minLength: 1, maxLength: 100 }),
  name: Type.String({ minLength: 1, maxLength: 200 }),
  address: Type.String(),
  location: GeoPointSchema,
  category: PoiCategorySchema,
  description: Type.Union([Type.String(), Type.Null()]),
  businessHours: Type.Union([Type.String(), Type.Record(Type.String(), Type.Unknown()), Type.Null()]),
  rating: Type.Union([Type.Number({ minimum: 0, maximum: 5 }), Type.Null()]),
  images: Type.Array(Type.String()),
  tags: Type.Array(Type.String()),
  sourceUpdatedAt: Type.Optional(Type.String())
}, { additionalProperties: false });

export const PoiSearchInputSchema = Type.Object({
  destination: Type.Optional(Type.String({ minLength: 1, maxLength: 50 })),
  adcode: Type.Optional(Type.String({ minLength: 1, maxLength: 20 })),
  keyword: Type.Optional(Type.String({ minLength: 1, maxLength: 100 })),
  category: Type.Optional(PoiCategorySchema),
  page: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 }))
}, { additionalProperties: false });

export const PoiSummarySchema = Type.Object({
  providerPoiId: Type.String({ minLength: 1 }),
  name: Type.String({ minLength: 1 }),
  address: Type.String(),
  location: GeoPointSchema,
  category: PoiCategorySchema,
  rating: Type.Union([Type.Number({ minimum: 0, maximum: 5 }), Type.Null()]),
  images: Type.Array(Type.String()),
  tags: Type.Array(Type.String())
}, { additionalProperties: false });

export const PoiListResponseDataSchema = Type.Object({
  items: Type.Array(PoiSummarySchema)
}, { additionalProperties: false });

export type PoiCategory = Static<typeof PoiCategorySchema>;
export type Destination = Static<typeof DestinationSchema>;
export type Poi = Static<typeof PoiSchema>;
export type PoiSearchInput = Static<typeof PoiSearchInputSchema>;
export type PoiSummary = Static<typeof PoiSummarySchema>;
export type PoiListResponseData = Static<typeof PoiListResponseDataSchema>;

