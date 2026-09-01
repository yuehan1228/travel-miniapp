import {
  char,
  index,
  integer,
  jsonb,
  pgTable,
  timestamp,
  uuid,
  varchar
} from 'drizzle-orm/pg-core';
import { trips } from './trips.js';
import { generationJobs } from './generation-jobs.js';

export const aiGenerationLogs = pgTable(
  'ai_generation_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    traceId: varchar('trace_id', { length: 64 }).notNull(),
    tripId: uuid('trip_id').references(() => trips.id),
    jobId: uuid('job_id').references(() => generationJobs.id),
    operation: varchar('operation', { length: 64 }).notNull(),
    provider: varchar('provider', { length: 64 }).notNull(),
    model: varchar('model', { length: 128 }).notNull(),
    promptVersion: varchar('prompt_version', { length: 32 }).notNull(),
    requestHash: char('request_hash', { length: 64 }).notNull(),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    latencyMs: integer('latency_ms'),
    status: varchar('status', { length: 32 }).notNull(),
    errorCode: varchar('error_code', { length: 64 }),
    contextSummary: jsonb('context_summary').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
  },
  (table) => ({
    tripIdCreatedAtIdx: index('ai_generation_logs_trip_id_created_at_idx').on(
      table.tripId,
      table.createdAt.desc()
    ),
    statusCreatedAtIdx: index('ai_generation_logs_status_created_at_idx').on(
      table.status,
      table.createdAt.desc()
    ),
    traceIdIdx: index('ai_generation_logs_trace_id_idx').on(table.traceId)
  })
);

export type AiGenerationLog = typeof aiGenerationLogs.$inferSelect;
export type NewAiGenerationLog = typeof aiGenerationLogs.$inferInsert;

