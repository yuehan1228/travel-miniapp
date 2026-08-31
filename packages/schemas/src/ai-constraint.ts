import { Type, type Static } from '@sinclair/typebox';
import { TimeStringSchema } from './common.js';
import { PoiCategorySchema } from './poi.js';
import { UserPreferenceSchema } from './trip-input.js';

export const DIETARY_RESTRICTIONS = [
  'no_spicy',
  'halal',
  'vegetarian',
  'no_seafood',
  'light_diet'
] as const;

export const DietaryRestrictionSchema = Type.Union([
  Type.Literal('no_spicy'),
  Type.Literal('halal'),
  Type.Literal('vegetarian'),
  Type.Literal('no_seafood'),
  Type.Literal('light_diet')
]);

export const MOBILITY_PREFERENCES = [
  'less_walking',
  'normal',
  'hiking',
  'elderly_friendly',
  'child_friendly'
] as const;

export const MobilityPreferenceSchema = Type.Union([
  Type.Literal('less_walking'),
  Type.Literal('normal'),
  Type.Literal('hiking'),
  Type.Literal('elderly_friendly'),
  Type.Literal('child_friendly')
]);

export const ParsedConstraintsSchema = Type.Object({
  avoidCategories: Type.Array(PoiCategorySchema, { uniqueItems: true }),
  dietaryRestrictions: Type.Array(DietaryRestrictionSchema, { uniqueItems: true }),
  mobility: Type.Optional(MobilityPreferenceSchema),
  dailyStartTime: Type.Optional(TimeStringSchema),
  dailyEndTime: Type.Optional(TimeStringSchema),
  preferredInterests: Type.Array(UserPreferenceSchema, { uniqueItems: true }),
  specialNotes: Type.Array(Type.String({ maxLength: 100 }), { maxItems: 10 })
}, { additionalProperties: false });

export type DietaryRestriction = Static<typeof DietaryRestrictionSchema>;
export type MobilityPreference = Static<typeof MobilityPreferenceSchema>;
export type ParsedConstraints = Static<typeof ParsedConstraintsSchema>;

