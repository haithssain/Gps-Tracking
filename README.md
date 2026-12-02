# GPS Tracking Platform

Multi-tenant GPS tracking SaaS monorepo built with pnpm, Turborepo, NestJS,
Next.js, PostgreSQL/PostGIS/TimescaleDB, Redis, BullMQ, Stripe Connect, and
MapLibre GL.

## Local development

Requirements: Node.js 20.19+, pnpm 12, and Docker Compose.

1. Copy `.env.example` to `.env`. Replace every local-only secret before using
   this stack outside a developer machine.
2. Start PostgreSQL, Redis, and Traccar:

   ```powershell
   docker compose --env-file .env -f infra/docker-compose.yml up -d
   ```

3. Install packages and apply migrations:

   ```powershell
   pnpm install
   pnpm db:migrate
   ```

4. Start the API and web app:

   ```powershell
   pnpm dev
   ```

The API listens on port 3000 and the Next.js application on port 3001. Traccar's
local administration UI is available on port 8082; GPS protocol ports
5000–5150 are published for device testing.

## Device provisioning and ingestion

Create the device in Traccar using its IMEI as the unique identifier, then add
the resulting numeric Traccar device ID and SIM ICCID in the fleet dashboard.
The ingest endpoint accepts authenticated Traccar position/event JSON at
`POST /api/v1/ingestion/traccar`. Traccar sends the configured bearer token;
the API validates input with Zod, resolves tenant ownership, caches the latest
location in Redis, publishes tenant-scoped events, and enqueues idempotent
BullMQ work. The worker persists batches, updates device state, evaluates
geofence transitions with PostGIS, and emits live events to authenticated
Socket.IO rooms.

New SIMs are not ingest-enabled until the subscription webhook activates them.
For local billing tests, configure Stripe Connect and a recurring
`STRIPE_SUBSCRIPTION_PRICE_ID`. The webhook URL is
`/api/v1/webhooks/stripe`; subscribe it to `invoice.paid`,
`invoice.payment_failed`, and `customer.subscription.deleted`.

The SIM adapter expects an authenticated provider API with
`POST /sims/{iccid}/activate` and `POST /sims/{iccid}/suspend` endpoints. Set
`SIM_PROVIDER_API_URL` and `SIM_PROVIDER_API_KEY`; the adapter sends a stable
`Idempotency-Key` for each Stripe event/device action. Webhook processing
returns an error when the provider is unavailable so Stripe can retry instead
of reporting a false success.

## Tenancy and white-label domains

Database migrations use `DATABASE_ADMIN_URL`; runtime services use the
least-privilege `DATABASE_URL` role. Tenant-scoped work runs in a transaction
that sets reseller and organization context for PostgreSQL RLS. Traccar-device,
Stripe-customer, and public-branding lookup functions expose only the minimum
mapping data required by their integrations.

An organization administrator can configure company name, color, HTTPS logo
URL, and custom domain in **Marque blanche**. Point the domain to the Next.js
deployment and configure `API_INTERNAL_URL` so Edge middleware can resolve the
host through the API's Redis cache. Use `NEXT_PUBLIC_API_URL` for browser API
and Socket.IO requests. Set `CORS_ORIGIN` and `APP_BASE_URL` to the deployed
origins.

MapLibre uses `NEXT_PUBLIC_MAP_STYLE_URL` when configured; otherwise it uses
the OpenStreetMap raster endpoint in `NEXT_PUBLIC_MAP_TILE_URL`. Select a
tile provider and usage plan appropriate for production traffic.

## Database and workspace commands

- `pnpm build` — build all workspace packages
- `pnpm typecheck` — type-check all workspace packages
- `pnpm --filter @gps-tracking/api test` — run focused ingestion normalization tests
- `pnpm db:generate` — generate a Drizzle migration from schema changes
- `pnpm db:migrate` — apply migrations with the admin connection

Migrations include PostGIS/TimescaleDB-specific hypertable, compression,
RLS, grants, and narrowly-scoped SQL functions in addition to generated Drizzle
DDL. Review generated migrations and preserve these policies when changing the
schema.

## Production checklist

Use managed PostgreSQL/TimescaleDB and Redis with backups, TLS, monitoring,
and network restrictions. Rotate the example passwords, use a randomly
generated JWT and Traccar token, configure real Stripe and SIM-provider
credentials, pin container image digests, and deploy a production map tile
provider. The included Compose file is for local development and does not
containerize the API or Next.js app.
