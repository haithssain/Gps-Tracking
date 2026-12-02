CREATE EXTENSION IF NOT EXISTS "postgis";--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS "timescaledb";--> statement-breakpoint
CREATE TYPE "public"."asset_type" AS ENUM('VEHICLE', 'TRAILER', 'EBIKE', 'EQUIPMENT', 'PERSON');--> statement-breakpoint
CREATE TYPE "public"."geofence_event_type" AS ENUM('ENTER', 'EXIT');--> statement-breakpoint
CREATE TYPE "public"."sim_status" AS ENUM('INVENTORY', 'ACTIVE', 'SUSPENDED');--> statement-breakpoint
CREATE TYPE "public"."subscription_status" AS ENUM('TRIAL', 'ACTIVE', 'PAST_DUE', 'CANCELED');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('ADMIN', 'MANAGER', 'VIEWER');--> statement-breakpoint
CREATE TABLE "assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reseller_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"device_id" uuid,
	"name" varchar(100) NOT NULL,
	"asset_type" "asset_type" NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assets_device_unique" UNIQUE("device_id")
);
--> statement-breakpoint
CREATE TABLE "devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reseller_id" uuid NOT NULL,
	"organization_id" uuid,
	"imei" varchar(20) NOT NULL,
	"iccid" varchar(25),
	"sim_status" "sim_status" DEFAULT 'INVENTORY' NOT NULL,
	"protocol" varchar(50) NOT NULL,
	"model_name" varchar(100),
	"last_seen_at" timestamp with time zone,
	"last_location" geography(Point, 4326),
	"last_battery_level" smallint,
	"ingest_token_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "devices_imei_unique" UNIQUE("imei"),
	CONSTRAINT "devices_iccid_unique" UNIQUE("iccid"),
	CONSTRAINT "devices_id_reseller_unique" UNIQUE("id","reseller_id"),
	CONSTRAINT "devices_id_reseller_org_unique" UNIQUE("id","reseller_id","organization_id")
);
--> statement-breakpoint
CREATE TABLE "geofence_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reseller_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"geofence_id" uuid NOT NULL,
	"event_type" "geofence_event_type" NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "geofences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reseller_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" varchar(100) NOT NULL,
	"area" geography(Polygon, 4326) NOT NULL,
	"alert_on_enter" boolean DEFAULT true NOT NULL,
	"alert_on_exit" boolean DEFAULT true NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "geofences_id_reseller_unique" UNIQUE("id","reseller_id"),
	CONSTRAINT "geofences_id_reseller_org_unique" UNIQUE("id","reseller_id","organization_id")
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reseller_id" uuid NOT NULL,
	"name" varchar(150) NOT NULL,
	"billing_email" varchar(255) NOT NULL,
	"stripe_customer_id" varchar(100),
	"subscription_status" "subscription_status" DEFAULT 'TRIAL' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organizations_id_reseller_unique" UNIQUE("id","reseller_id")
);
--> statement-breakpoint
CREATE TABLE "positions" (
	"time" timestamp with time zone NOT NULL,
	"device_id" uuid NOT NULL,
	"location" geography(Point, 4326) NOT NULL,
	"speed_kmh" real DEFAULT 0 NOT NULL,
	"heading" smallint DEFAULT 0 NOT NULL,
	"altitude" real DEFAULT 0 NOT NULL,
	"ignition" boolean,
	"battery_level" smallint,
	"raw_attributes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "positions_time_device_pk" PRIMARY KEY("time","device_id")
);
--> statement-breakpoint
CREATE TABLE "resellers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_name" varchar(150) NOT NULL,
	"custom_domain" varchar(255),
	"branding_config" jsonb DEFAULT '{"primary_color":"#0F172A","logo_url":""}'::jsonb NOT NULL,
	"stripe_connect_account_id" varchar(100),
	"commission_rate" numeric(5, 2) DEFAULT '10.00' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resellers_custom_domain_unique" UNIQUE("custom_domain")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reseller_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"email" varchar(255) NOT NULL,
	"password_hash" text NOT NULL,
	"role" "user_role" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_reseller_email_unique" UNIQUE("reseller_id","email")
);
--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_reseller_id_resellers_id_fk" FOREIGN KEY ("reseller_id") REFERENCES "public"."resellers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_organization_reseller_fk" FOREIGN KEY ("organization_id","reseller_id") REFERENCES "public"."organizations"("id","reseller_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_device_reseller_org_fk" FOREIGN KEY ("device_id","reseller_id","organization_id") REFERENCES "public"."devices"("id","reseller_id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_reseller_id_resellers_id_fk" FOREIGN KEY ("reseller_id") REFERENCES "public"."resellers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_organization_reseller_fk" FOREIGN KEY ("organization_id","reseller_id") REFERENCES "public"."organizations"("id","reseller_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "geofence_events" ADD CONSTRAINT "geofence_events_reseller_id_resellers_id_fk" FOREIGN KEY ("reseller_id") REFERENCES "public"."resellers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "geofence_events" ADD CONSTRAINT "geofence_events_organization_reseller_fk" FOREIGN KEY ("organization_id","reseller_id") REFERENCES "public"."organizations"("id","reseller_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "geofence_events" ADD CONSTRAINT "geofence_events_device_reseller_org_fk" FOREIGN KEY ("device_id","reseller_id","organization_id") REFERENCES "public"."devices"("id","reseller_id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "geofence_events" ADD CONSTRAINT "geofence_events_geofence_reseller_org_fk" FOREIGN KEY ("geofence_id","reseller_id","organization_id") REFERENCES "public"."geofences"("id","reseller_id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "geofences" ADD CONSTRAINT "geofences_reseller_id_resellers_id_fk" FOREIGN KEY ("reseller_id") REFERENCES "public"."resellers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "geofences" ADD CONSTRAINT "geofences_organization_reseller_fk" FOREIGN KEY ("organization_id","reseller_id") REFERENCES "public"."organizations"("id","reseller_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_reseller_id_resellers_id_fk" FOREIGN KEY ("reseller_id") REFERENCES "public"."resellers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "positions" ADD CONSTRAINT "positions_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_reseller_id_resellers_id_fk" FOREIGN KEY ("reseller_id") REFERENCES "public"."resellers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_organization_reseller_fk" FOREIGN KEY ("organization_id","reseller_id") REFERENCES "public"."organizations"("id","reseller_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assets_organization_idx" ON "assets" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "devices_organization_idx" ON "devices" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_geofence_events_org_time" ON "geofence_events" USING btree ("organization_id","occurred_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_geofences_area" ON "geofences" USING gist ("area");--> statement-breakpoint
CREATE INDEX "geofences_organization_idx" ON "geofences" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "organizations_reseller_idx" ON "organizations" USING btree ("reseller_id");--> statement-breakpoint
CREATE INDEX "idx_positions_device_time" ON "positions" USING btree ("device_id","time" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "users_organization_idx" ON "users" USING btree ("organization_id");--> statement-breakpoint
SELECT create_hypertable(
	'positions',
	'time',
	chunk_time_interval => INTERVAL '1 day',
	if_not_exists => TRUE
);--> statement-breakpoint
ALTER TABLE positions SET (
	timescaledb.compress,
	timescaledb.compress_segmentby = 'device_id'
);--> statement-breakpoint
SELECT add_compression_policy('positions', INTERVAL '7 days', if_not_exists => TRUE);--> statement-breakpoint
ALTER TABLE resellers ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE users ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE devices ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE assets ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE geofences ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE positions ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE geofence_events ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE resellers FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE users FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE devices FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE assets FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE geofences FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE positions FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE geofence_events FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation_resellers ON resellers
	USING (id = NULLIF(current_setting('app.current_reseller_id', TRUE), '')::UUID)
	WITH CHECK (id = NULLIF(current_setting('app.current_reseller_id', TRUE), '')::UUID);--> statement-breakpoint
CREATE POLICY tenant_isolation_organizations ON organizations
	USING (reseller_id = NULLIF(current_setting('app.current_reseller_id', TRUE), '')::UUID)
	WITH CHECK (reseller_id = NULLIF(current_setting('app.current_reseller_id', TRUE), '')::UUID);--> statement-breakpoint
CREATE POLICY tenant_isolation_users ON users
	USING (reseller_id = NULLIF(current_setting('app.current_reseller_id', TRUE), '')::UUID)
	WITH CHECK (reseller_id = NULLIF(current_setting('app.current_reseller_id', TRUE), '')::UUID);--> statement-breakpoint
CREATE POLICY tenant_isolation_devices ON devices
	USING (
		reseller_id = NULLIF(current_setting('app.current_reseller_id', TRUE), '')::UUID
		AND organization_id = NULLIF(current_setting('app.current_organization_id', TRUE), '')::UUID
	)
	WITH CHECK (
		reseller_id = NULLIF(current_setting('app.current_reseller_id', TRUE), '')::UUID
		AND organization_id = NULLIF(current_setting('app.current_organization_id', TRUE), '')::UUID
	);--> statement-breakpoint
CREATE POLICY tenant_isolation_assets ON assets
	USING (
		reseller_id = NULLIF(current_setting('app.current_reseller_id', TRUE), '')::UUID
		AND organization_id = NULLIF(current_setting('app.current_organization_id', TRUE), '')::UUID
	)
	WITH CHECK (
		reseller_id = NULLIF(current_setting('app.current_reseller_id', TRUE), '')::UUID
		AND organization_id = NULLIF(current_setting('app.current_organization_id', TRUE), '')::UUID
	);--> statement-breakpoint
CREATE POLICY tenant_isolation_geofences ON geofences
	USING (
		reseller_id = NULLIF(current_setting('app.current_reseller_id', TRUE), '')::UUID
		AND organization_id = NULLIF(current_setting('app.current_organization_id', TRUE), '')::UUID
	)
	WITH CHECK (
		reseller_id = NULLIF(current_setting('app.current_reseller_id', TRUE), '')::UUID
		AND organization_id = NULLIF(current_setting('app.current_organization_id', TRUE), '')::UUID
	);--> statement-breakpoint
CREATE POLICY tenant_isolation_positions ON positions
	USING (EXISTS (
		SELECT 1
		FROM devices AS d
		WHERE d.id = positions.device_id
			AND d.reseller_id = NULLIF(current_setting('app.current_reseller_id', TRUE), '')::UUID
			AND d.organization_id = NULLIF(current_setting('app.current_organization_id', TRUE), '')::UUID
	))
	WITH CHECK (EXISTS (
		SELECT 1
		FROM devices AS d
		WHERE d.id = positions.device_id
			AND d.reseller_id = NULLIF(current_setting('app.current_reseller_id', TRUE), '')::UUID
			AND d.organization_id = NULLIF(current_setting('app.current_organization_id', TRUE), '')::UUID
	));--> statement-breakpoint
CREATE POLICY tenant_isolation_geofence_events ON geofence_events
	USING (
		reseller_id = NULLIF(current_setting('app.current_reseller_id', TRUE), '')::UUID
		AND organization_id = NULLIF(current_setting('app.current_organization_id', TRUE), '')::UUID
	)
	WITH CHECK (
		reseller_id = NULLIF(current_setting('app.current_reseller_id', TRUE), '')::UUID
		AND organization_id = NULLIF(current_setting('app.current_organization_id', TRUE), '')::UUID
	);--> statement-breakpoint
GRANT INSERT ON resellers TO gps_app;--> statement-breakpoint
GRANT SELECT, INSERT ON organizations, users TO gps_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON devices TO gps_app;--> statement-breakpoint
GRANT SELECT, INSERT ON assets, geofences, positions, geofence_events TO gps_app;