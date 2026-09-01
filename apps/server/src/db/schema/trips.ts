import { sql } from 'drizzle-orm';
import {
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar
} from 'drizzle-orm/pg-core';
import { users } from './users.js';

export const trips = pgTable('trips', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  destinationName: varchar('destination_name', { length: 100 }).notNull(),
  destinationAdcode: varchar('destination_adcode', { length: 20 }).notNull(),
  destinationCityCode: varchar('destination_city_code', { length: 20 }).notNull(),
  destinationLatitude: doublePrecision('destination_latitude').notNull(),
  destinationLongitude: doublePrecision('destination_longitude').notNull(),
  startDate: date('start_date').notNull(),
  endDate: date('end_date').notNull(),
  peopleCount: smallint('people_count').notNull(),
  departureCity: varchar('departure_city', { length: 50 }),
  budgetTotal: numeric('budget_total', { precision: 12, scale: 2 }),
  preferences: text('preferences').array().notNull().default(sql`'{}'::text[]`),
  pace: varchar('pace', { length: 16 }).notNull(),
  transportPreference: varchar('transport_preference', { length: 32 }).notNull(),
  additionalRequirements: varchar('additional_requirements', { length: 500 }),
  shareToken: varchar('share_token', { length: 64 }),
  status: varchar('status', { length: 20 }).notNull().default('draft'),
  currentVersion: integer('current_version').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' })
}, (table) => [
  uniqueIndex('trips_share_token_idx').on(table.shareToken),
  index('trips_user_updated_idx').on(table.userId, table.updatedAt.desc()).where(sql`${table.deletedAt} IS NULL`),
  index('trips_status_updated_idx').on(table.status, table.updatedAt),
  check('trips_date_check', sql`${table.endDate} >= ${table.startDate}`),
  check('trips_people_count_check', sql`${table.peopleCount} >= 1 AND ${table.peopleCount} <= 20`),
  check('trips_budget_total_check', sql`${table.budgetTotal} IS NULL OR ${table.budgetTotal} >= 0`),
  check('trips_pace_check', sql`${table.pace} IN ('relaxed', 'normal', 'intensive')`),
  check('trips_transport_preference_check', sql`${table.transportPreference} IN ('public_transit', 'taxi', 'driving', 'walk_transit')`),
  check('trips_status_check', sql`${table.status} IN ('draft', 'queued', 'generating', 'ready', 'failed')`)
]);

export const tripVersions = pgTable('trip_versions', {
  id: uuid('id').defaultRandom().primaryKey(),
  tripId: uuid('trip_id').notNull().references(() => trips.id, { onDelete: 'cascade' }),
  version: integer('version').notNull(),
  sourceVersion: integer('source_version'),
  changeType: varchar('change_type', { length: 32 }).notNull().default('initial'),
  requestSnapshot: jsonb('request_snapshot').notNull(),
  planSnapshot: jsonb('plan_snapshot').notNull(),
  promptVersion: varchar('prompt_version', { length: 32 }).notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow()
}, (table) => [
  uniqueIndex('trip_versions_trip_version_idx').on(table.tripId, table.version),
  check('trip_versions_version_check', sql`${table.version} >= 1`),
  check('trip_versions_change_type_check', sql`${table.changeType} IN ('initial', 'regenerate_day', 'replace_item', 'adjust')`)
]);

export const tripDays = pgTable('trip_days', {
  id: uuid('id').defaultRandom().primaryKey(),
  tripVersionId: uuid('trip_version_id').notNull().references(() => tripVersions.id, { onDelete: 'cascade' }),
  dayIndex: smallint('day_index').notNull(),
  tripDate: date('trip_date').notNull(),
  summary: text('summary').notNull(),
  weatherSnapshot: jsonb('weather_snapshot').notNull().default(sql`'{}'::jsonb`)
}, (table) => [
  uniqueIndex('trip_days_version_day_index_idx').on(table.tripVersionId, table.dayIndex),
  uniqueIndex('trip_days_version_trip_date_idx').on(table.tripVersionId, table.tripDate),
  check('trip_days_day_index_check', sql`${table.dayIndex} >= 1`)
]);

export const tripItems = pgTable('trip_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  tripDayId: uuid('trip_day_id').notNull().references(() => tripDays.id, { onDelete: 'cascade' }),
  sortOrder: smallint('sort_order').notNull(),
  itemType: varchar('item_type', { length: 32 }).notNull(),
  poiId: uuid('poi_id'),
  providerPoiId: varchar('provider_poi_id', { length: 64 }),
  nameSnapshot: text('name_snapshot').notNull(),
  addressSnapshot: text('address_snapshot'),
  locationSnapshot: jsonb('location_snapshot'),
  startTime: varchar('start_time', { length: 8 }).notNull(),
  endTime: varchar('end_time', { length: 8 }).notNull(),
  description: text('description'),
  recommendationReason: text('recommendation_reason'),
  estimatedCost: numeric('estimated_cost', { precision: 12, scale: 2 }),
  costBasis: varchar('cost_basis', { length: 32 }),
  businessHoursStatus: varchar('business_hours_status', { length: 32 }),
  transportToNext: jsonb('transport_to_next'),
  tips: jsonb('tips').notNull().default(sql`'[]'::jsonb`)
}, (table) => [
  uniqueIndex('trip_items_day_sort_order_idx').on(table.tripDayId, table.sortOrder),
  index('trip_items_poi_id_idx').on(table.poiId),
  index('trip_items_provider_poi_id_idx').on(table.providerPoiId),
  check('trip_items_item_type_check', sql`${table.itemType} IN ('attraction', 'food', 'transport', 'accommodation', 'rest')`),
  check('trip_items_cost_basis_check', sql`${table.costBasis} IS NULL OR ${table.costBasis} IN ('provider', 'user_input', 'model_estimate', 'unknown')`),
  check('trip_items_business_hours_status_check', sql`${table.businessHoursStatus} IS NULL OR ${table.businessHoursStatus} IN ('verified', 'unknown', 'conflict')`),
  check('trip_items_sort_order_check', sql`${table.sortOrder} >= 0`)
]);

export type Trip = typeof trips.$inferSelect;
export type NewTrip = typeof trips.$inferInsert;
export type TripVersion = typeof tripVersions.$inferSelect;
export type NewTripVersion = typeof tripVersions.$inferInsert;
export type TripDay = typeof tripDays.$inferSelect;
export type NewTripDay = typeof tripDays.$inferInsert;
export type TripItem = typeof tripItems.$inferSelect;
export type NewTripItem = typeof tripItems.$inferInsert;

