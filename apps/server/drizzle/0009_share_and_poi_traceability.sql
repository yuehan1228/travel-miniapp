ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "share_token" varchar(64);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "trips_share_token_idx" ON "trips" USING btree ("share_token");--> statement-breakpoint
ALTER TABLE "trip_items" ADD COLUMN IF NOT EXISTS "provider_poi_id" varchar(64);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "trip_items_provider_poi_id_idx" ON "trip_items" USING btree ("provider_poi_id");

