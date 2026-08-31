import { sql } from 'drizzle-orm';
import {
  check,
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
import { trips } from './trips.js';
import { users } from './users.js';

export const generationJobs = pgTable('generation_jobs', {
  id: uuid('id').defaultRandom().primaryKey(),
  tripId: uuid('trip_id').notNull().references(() => trips.id, { onDelete: 'cascade' }),
  requestedBy: uuid('requested_by').references(() => users.id, { onDelete: 'set null' }),
  jobType: varchar('job_type', { length: 32 }).notNull().default('generate'),
  payload: jsonb('payload').notNull().default(sql`'{}'::jsonb`),
  status: varchar('status', { length: 20 }).notNull().default('queued'),
  stage: varchar('stage', { length: 32 }).notNull().default('queued'),
  progress: smallint('progress').notNull().default(0),
  attempts: smallint('attempts').notNull().default(0),
  availableAt: timestamp('available_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  lockedAt: timestamp('locked_at', { withTimezone: true, mode: 'date' }),
  startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }),
  finishedAt: timestamp('finished_at', { withTimezone: true, mode: 'date' }),
  errorCode: varchar('error_code', { length: 64 }),
  errorMessage: text('error_message'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow()
}, (table) => [
  uniqueIndex('generation_jobs_active_trip_idx')
    .on(table.tripId)
    .where(sql`${table.status} IN ('queued', 'running')`),
  index('generation_jobs_status_available_idx')
    .on(table.status, table.availableAt, table.createdAt)
    .where(sql`${table.status} IN ('queued', 'running')`),
  check('generation_jobs_type_check', sql`${table.jobType} IN ('generate', 'regenerate_day', 'replace_item', 'adjust')`),
  check('generation_jobs_status_check', sql`${table.status} IN ('queued', 'running', 'succeeded', 'failed')`),
  check('generation_jobs_progress_check', sql`${table.progress} >= 0 AND ${table.progress} <= 100`),
  check('generation_jobs_attempts_check', sql`${table.attempts} >= 0`)
]);

export type GenerationJob = typeof generationJobs.$inferSelect;
export type NewGenerationJob = typeof generationJobs.$inferInsert;

