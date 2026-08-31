import {
  pgTable,
  uuid,
  varchar,
  text,
  numeric,
  jsonb,
  timestamp,
  uniqueIndex,
  index
} from 'drizzle-orm/pg-core';

export const pois = pgTable(
  'pois',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    provider: varchar('provider', { length: 32 }).notNull(),
    providerPoiId: varchar('provider_poi_id', { length: 64 }).notNull(),
    cityAdcode: varchar('city_adcode', { length: 20 }).notNull(),
    cityName: varchar('city_name', { length: 100 }).notNull(),
    name: varchar('name', { length: 200 }).notNull(),
    address: text('address').notNull().default(''),
    latitude: numeric('latitude', { precision: 10, scale: 6 }).notNull(),
    longitude: numeric('longitude', { precision: 10, scale: 6 }).notNull(),
    category: varchar('category', { length: 32 }).notNull(),
    description: text('description'),
    businessHours: jsonb('business_hours'),
    rating: numeric('rating', { precision: 2, scale: 1 }),
    images: jsonb('images').$type<string[]>().notNull().default([]),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    rawPayload: jsonb('raw_payload'),
    fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    uqProviderPoiId: uniqueIndex('uq_pois_provider_poi_id').on(table.provider, table.providerPoiId),
    idxCityCategory: index('idx_pois_city_category').on(table.cityAdcode, table.category),
    idxExpiresAt: index('idx_pois_expires_at').on(table.expiresAt)
  })
);

export type PoiRecord = typeof pois.$inferSelect;
export type NewPoiRecord = typeof pois.$inferInsert;

