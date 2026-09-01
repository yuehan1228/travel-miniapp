ALTER TABLE "trips" ADD COLUMN "share_token" varchar(64);--> statement-breakpoint
CREATE UNIQUE INDEX "trips_share_token_idx" ON "trips" USING btree ("share_token");