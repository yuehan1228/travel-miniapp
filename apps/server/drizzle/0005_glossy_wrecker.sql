CREATE TABLE "generation_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"requested_by" uuid,
	"job_type" varchar(32) DEFAULT 'generate' NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" varchar(20) DEFAULT 'queued' NOT NULL,
	"stage" varchar(32) DEFAULT 'queued' NOT NULL,
	"progress" smallint DEFAULT 0 NOT NULL,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"error_code" varchar(64),
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "generation_jobs_type_check" CHECK ("generation_jobs"."job_type" IN ('generate', 'regenerate_day', 'replace_item', 'adjust')),
	CONSTRAINT "generation_jobs_status_check" CHECK ("generation_jobs"."status" IN ('queued', 'running', 'succeeded', 'failed')),
	CONSTRAINT "generation_jobs_progress_check" CHECK ("generation_jobs"."progress" >= 0 AND "generation_jobs"."progress" <= 100),
	CONSTRAINT "generation_jobs_attempts_check" CHECK ("generation_jobs"."attempts" >= 0)
);
--> statement-breakpoint
ALTER TABLE "generation_jobs" ADD CONSTRAINT "generation_jobs_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generation_jobs" ADD CONSTRAINT "generation_jobs_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "generation_jobs_active_trip_idx" ON "generation_jobs" USING btree ("trip_id") WHERE "generation_jobs"."status" IN ('queued', 'running');--> statement-breakpoint
CREATE INDEX "generation_jobs_status_available_idx" ON "generation_jobs" USING btree ("status","available_at","created_at") WHERE "generation_jobs"."status" IN ('queued', 'running');