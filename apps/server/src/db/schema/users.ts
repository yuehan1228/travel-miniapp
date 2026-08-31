import { sql } from 'drizzle-orm';
import { check, jsonb, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  openid: varchar('openid', { length: 64 }).notNull().unique(),
  unionid: varchar('unionid', { length: 64 }),
  nickname: varchar('nickname', { length: 100 }),
  avatarUrl: text('avatar_url'),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow()
}, (table) => [
  uniqueIndex('users_unionid_idx').on(table.unionid).where(sql`${table.unionid} IS NOT NULL`)
]);

export const userPreferences = pgTable('user_preferences', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }).unique(),
  preferences: text('preferences').array().notNull().default(sql`'{}'::text[]`),
  pace: varchar('pace', { length: 16 }),
  transportPreference: varchar('transport_preference', { length: 32 }),
  constraints: jsonb('constraints').notNull().default(sql`'{}'::jsonb`),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow()
}, (table) => [
  check('user_preferences_pace_check', sql`${table.pace} IS NULL OR ${table.pace} IN ('relaxed', 'normal', 'intensive')`),
  check('user_preferences_transport_preference_check', sql`${table.transportPreference} IS NULL OR ${table.transportPreference} IN ('public_transit', 'taxi', 'driving', 'walk_transit')`)
]);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type UserPreferences = typeof userPreferences.$inferSelect;
export type NewUserPreferences = typeof userPreferences.$inferInsert;

