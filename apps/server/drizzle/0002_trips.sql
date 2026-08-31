CREATE TABLE "trip_days" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_version_id" uuid NOT NULL,
	"day_index" smallint NOT NULL,
	"trip_date" date NOT NULL,
	"summary" text NOT NULL,
	"weather_snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "trip_days_day_index_check" CHECK ("trip_days"."day_index" >= 1)
);
--> statement-breakpoint
CREATE TABLE "trip_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_day_id" uuid NOT NULL,
	"sort_order" smallint NOT NULL,
	"item_type" varchar(32) NOT NULL,
	"poi_id" uuid,
	"name_snapshot" text NOT NULL,
	"address_snapshot" text,
	"location_snapshot" jsonb,
	"start_time" varchar(8) NOT NULL,
	"end_time" varchar(8) NOT NULL,
	"description" text,
	"recommendation_reason" text,
	"estimated_cost" numeric(12, 2),
	"cost_basis" varchar(32),
	"business_hours_status" varchar(32),
	"transport_to_next" jsonb,
	"tips" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "trip_items_item_type_check" CHECK ("trip_items"."item_type" IN ('attraction', 'food', 'transport', 'accommodation', 'rest')),
	CONSTRAINT "trip_items_cost_basis_check" CHECK ("trip_items"."cost_basis" IS NULL OR "trip_items"."cost_basis" IN ('provider', 'user_input', 'model_estimate', 'unknown')),
	CONSTRAINT "trip_items_business_hours_status_check" CHECK ("trip_items"."business_hours_status" IS NULL OR "trip_items"."business_hours_status" IN ('verified', 'unknown', 'conflict')),
	CONSTRAINT "trip_items_sort_order_check" CHECK ("trip_items"."sort_order" >= 0)
);
--> statement-breakpoint
CREATE TABLE "trip_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"source_version" integer,
	"change_type" varchar(32) DEFAULT 'initial' NOT NULL,
	"request_snapshot" jsonb NOT NULL,
	"plan_snapshot" jsonb NOT NULL,
	"prompt_version" varchar(32) NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trip_versions_version_check" CHECK ("trip_versions"."version" >= 1),
	CONSTRAINT "trip_versions_change_type_check" CHECK ("trip_versions"."change_type" IN ('initial', 'regenerate_day', 'replace_item', 'adjust'))
);
--> statement-breakpoint
CREATE TABLE "trips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"destination_name" varchar(100) NOT NULL,
	"destination_adcode" varchar(20) NOT NULL,
	"destination_city_code" varchar(20) NOT NULL,
	"destination_latitude" double precision NOT NULL,
	"destination_longitude" double precision NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"people_count" smallint NOT NULL,
	"departure_city" varchar(50),
	"budget_total" numeric(12, 2),
	"preferences" text[] DEFAULT '{}'::text[] NOT NULL,
	"pace" varchar(16) NOT NULL,
	"transport_preference" varchar(32) NOT NULL,
	"additional_requirements" varchar(500),
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"current_version" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "trips_date_check" CHECK ("trips"."end_date" >= "trips"."start_date"),
	CONSTRAINT "trips_people_count_check" CHECK ("trips"."people_count" >= 1 AND "trips"."people_count" <= 20),
	CONSTRAINT "trips_budget_total_check" CHECK ("trips"."budget_total" IS NULL OR "trips"."budget_total" >= 0),
	CONSTRAINT "trips_pace_check" CHECK ("trips"."pace" IN ('relaxed', 'normal', 'intensive')),
	CONSTRAINT "trips_transport_preference_check" CHECK ("trips"."transport_preference" IN ('public_transit', 'taxi', 'driving', 'walk_transit')),
	CONSTRAINT "trips_status_check" CHECK ("trips"."status" IN ('draft', 'queued', 'generating', 'ready', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "trip_days" ADD CONSTRAINT "trip_days_trip_version_id_trip_versions_id_fk" FOREIGN KEY ("trip_version_id") REFERENCES "public"."trip_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_items" ADD CONSTRAINT "trip_items_trip_day_id_trip_days_id_fk" FOREIGN KEY ("trip_day_id") REFERENCES "public"."trip_days"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_versions" ADD CONSTRAINT "trip_versions_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_versions" ADD CONSTRAINT "trip_versions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "trip_days_version_day_index_idx" ON "trip_days" USING btree ("trip_version_id","day_index");--> statement-breakpoint
CREATE UNIQUE INDEX "trip_days_version_trip_date_idx" ON "trip_days" USING btree ("trip_version_id","trip_date");--> statement-breakpoint
CREATE UNIQUE INDEX "trip_items_day_sort_order_idx" ON "trip_items" USING btree ("trip_day_id","sort_order");--> statement-breakpoint
CREATE INDEX "trip_items_poi_id_idx" ON "trip_items" USING btree ("poi_id");--> statement-breakpoint
CREATE UNIQUE INDEX "trip_versions_trip_version_idx" ON "trip_versions" USING btree ("trip_id","version");--> statement-breakpoint
CREATE INDEX "trips_user_updated_idx" ON "trips" USING btree ("user_id","updated_at" DESC NULLS LAST) WHERE "trips"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "trips_status_updated_idx" ON "trips" USING btree ("status","updated_at");