CREATE TABLE "device_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reseller_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"traccar_event_id" integer NOT NULL,
	"event_type" varchar(100) NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"raw_attributes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "device_events_traccar_id_unique" UNIQUE("device_id","traccar_event_id")
);
--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "traccar_device_id" integer;--> statement-breakpoint
ALTER TABLE "device_events" ADD CONSTRAINT "device_events_reseller_id_resellers_id_fk" FOREIGN KEY ("reseller_id") REFERENCES "public"."resellers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_events" ADD CONSTRAINT "device_events_device_reseller_org_fk" FOREIGN KEY ("device_id","reseller_id","organization_id") REFERENCES "public"."devices"("id","reseller_id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "device_events_organization_time_idx" ON "device_events" USING btree ("organization_id","occurred_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_traccar_id_unique" UNIQUE("traccar_device_id");
--> statement-breakpoint
ALTER TABLE device_events ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE device_events FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation_device_events ON device_events
	USING (
		reseller_id = NULLIF(current_setting('app.current_reseller_id', TRUE), '')::UUID
		AND organization_id = NULLIF(current_setting('app.current_organization_id', TRUE), '')::UUID
	)
	WITH CHECK (
		reseller_id = NULLIF(current_setting('app.current_reseller_id', TRUE), '')::UUID
		AND organization_id = NULLIF(current_setting('app.current_organization_id', TRUE), '')::UUID
	);--> statement-breakpoint
GRANT SELECT, INSERT ON device_events TO gps_app;--> statement-breakpoint
CREATE FUNCTION public.resolve_traccar_devices(p_traccar_device_ids integer[])
RETURNS TABLE (
	device_id uuid,
	reseller_id uuid,
	organization_id uuid,
	traccar_device_id integer,
	imei varchar,
	protocol varchar,
	sim_status sim_status
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
	SELECT d.id, d.reseller_id, d.organization_id, d.traccar_device_id,
		d.imei, d.protocol, d.sim_status
	FROM public.devices AS d
	WHERE d.traccar_device_id = ANY (p_traccar_device_ids)
		AND d.organization_id IS NOT NULL
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.resolve_traccar_devices(integer[]) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.resolve_traccar_devices(integer[]) TO gps_app;--> statement-breakpoint
CREATE FUNCTION public.resolve_stripe_customer(p_customer_id text)
RETURNS TABLE (reseller_id uuid, organization_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
	SELECT o.reseller_id, o.id
	FROM public.organizations AS o
	WHERE o.stripe_customer_id = p_customer_id
	LIMIT 1
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.resolve_stripe_customer(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.resolve_stripe_customer(text) TO gps_app;--> statement-breakpoint
GRANT SELECT, UPDATE ON resellers TO gps_app;--> statement-breakpoint
GRANT UPDATE ON organizations TO gps_app;--> statement-breakpoint
CREATE FUNCTION public.resolve_reseller_branding(p_domain text)
RETURNS TABLE (
	id uuid,
	company_name varchar,
	branding_config jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
	SELECT r.id, r.company_name, r.branding_config
	FROM public.resellers AS r
	WHERE lower(r.custom_domain) = lower(p_domain)
		AND r.is_active = TRUE
	LIMIT 1
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.resolve_reseller_branding(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.resolve_reseller_branding(text) TO gps_app;