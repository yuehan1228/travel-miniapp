CREATE TABLE "pois" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" varchar(32) NOT NULL,
	"provider_poi_id" varchar(64) NOT NULL,
	"city_adcode" varchar(20) NOT NULL,
	"city_name" varchar(100) NOT NULL,
	"name" varchar(200) NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"latitude" numeric(10, 6) NOT NULL,
	"longitude" numeric(10, 6) NOT NULL,
	"category" varchar(32) NOT NULL,
	"description" text,
	"business_hours" jsonb,
	"rating" numeric(2, 1),
	"images" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"raw_payload" jsonb,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "uq_pois_provider_poi_id" ON "pois" USING btree ("provider","provider_poi_id");--> statement-breakpoint
CREATE INDEX "idx_pois_city_category" ON "pois" USING btree ("city_adcode","category");--> statement-breakpoint
CREATE INDEX "idx_pois_expires_at" ON "pois" USING btree ("expires_at");