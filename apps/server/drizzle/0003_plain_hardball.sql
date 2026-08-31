CREATE TABLE "climate_normals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_key" varchar(64) NOT NULL,
	"month" smallint NOT NULL,
	"payload" jsonb NOT NULL,
	"source_name" text NOT NULL,
	"source_url" text NOT NULL,
	"reference_period" text NOT NULL,
	"version" text NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "climate_normals_month_check" CHECK ("climate_normals"."month" >= 1 AND "climate_normals"."month" <= 12)
);
--> statement-breakpoint
CREATE TABLE "weather_cache" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" varchar(32) NOT NULL,
	"location_key" varchar(64) NOT NULL,
	"weather_date" date NOT NULL,
	"weather_type" varchar(32) NOT NULL,
	"payload" jsonb NOT NULL,
	"source_updated_at" timestamp with time zone NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "weather_cache_type_check" CHECK ("weather_cache"."weather_type" IN ('forecast', 'climate_reference', 'unavailable'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "climate_normals_loc_month_version_idx" ON "climate_normals" USING btree ("location_key","month","version");--> statement-breakpoint
CREATE UNIQUE INDEX "weather_cache_provider_loc_date_type_idx" ON "weather_cache" USING btree ("provider","location_key","weather_date","weather_type");--> statement-breakpoint
CREATE INDEX "weather_cache_expires_at_idx" ON "weather_cache" USING btree ("expires_at");