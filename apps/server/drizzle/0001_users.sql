CREATE TABLE "user_preferences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"preferences" text[] DEFAULT '{}'::text[] NOT NULL,
	"pace" varchar(16),
	"transport_preference" varchar(32),
	"constraints" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_preferences_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "user_preferences_pace_check" CHECK ("user_preferences"."pace" IS NULL OR "user_preferences"."pace" IN ('relaxed', 'normal', 'intensive')),
	CONSTRAINT "user_preferences_transport_preference_check" CHECK ("user_preferences"."transport_preference" IS NULL OR "user_preferences"."transport_preference" IN ('public_transit', 'taxi', 'driving', 'walk_transit'))
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"openid" varchar(64) NOT NULL,
	"unionid" varchar(64),
	"nickname" varchar(100),
	"avatar_url" text,
	"last_login_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_openid_unique" UNIQUE("openid")
);
--> statement-breakpoint
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "users_unionid_idx" ON "users" USING btree ("unionid") WHERE "users"."unionid" IS NOT NULL;