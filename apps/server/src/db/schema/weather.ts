import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar
} from 'drizzle-orm/pg-core';
import type { WeatherInfo } from '@travel-miniapp/schemas';

export interface ClimateNormalPayload {
  condition?: string;
  tempMinC?: number | null;
  tempMaxC?: number | null;
  precipitationMm?: number | null;
  windScale?: string | null;
  airQuality?: string | null;
  typicalCharacteristics?: string[];
  [key: string]: unknown;
}

export const weatherCache = pgTable('weather_cache', {
  id: uuid('id').defaultRandom().primaryKey(),
  provider: varchar('provider', { length: 32 }).notNull(),
  locationKey: varchar('location_key', { length: 64 }).notNull(),
  weatherDate: date('weather_date').notNull(),
  weatherType: varchar('weather_type', { length: 32 }).notNull(),
  payload: jsonb('payload').$type<WeatherInfo>().notNull(),
  sourceUpdatedAt: timestamp('source_updated_at', { withTimezone: true, mode: 'date' }).notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull()
}, (table) => [
  uniqueIndex('weather_cache_provider_loc_date_type_idx').on(
    table.provider,
    table.locationKey,
    table.weatherDate,
    table.weatherType
  ),
  index('weather_cache_expires_at_idx').on(table.expiresAt),
  check(
    'weather_cache_type_check',
    sql`${table.weatherType} IN ('forecast', 'climate_reference', 'unavailable')`
  )
]);

export const climateNormals = pgTable('climate_normals', {
  id: uuid('id').defaultRandom().primaryKey(),
  locationKey: varchar('location_key', { length: 64 }).notNull(),
  month: smallint('month').notNull(),
  payload: jsonb('payload').$type<ClimateNormalPayload>().notNull(),
  sourceName: text('source_name').notNull(),
  sourceUrl: text('source_url').notNull(),
  referencePeriod: text('reference_period').notNull(),
  version: text('version').notNull(),
  importedAt: timestamp('imported_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow()
}, (table) => [
  uniqueIndex('climate_normals_loc_month_version_idx').on(
    table.locationKey,
    table.month,
    table.version
  ),
  check('climate_normals_month_check', sql`${table.month} >= 1 AND ${table.month} <= 12`)
]);

export type WeatherCacheRecord = typeof weatherCache.$inferSelect;
export type NewWeatherCacheRecord = typeof weatherCache.$inferInsert;
export type ClimateNormalRecord = typeof climateNormals.$inferSelect;
export type NewClimateNormalRecord = typeof climateNormals.$inferInsert;

