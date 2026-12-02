# GPS Tracking Platform

Multi-tenant GPS tracking SaaS monorepo built with pnpm, Turborepo, NestJS,
Next.js, PostgreSQL/PostGIS/TimescaleDB, Redis, BullMQ, Stripe Connect, and
MapLibre GL.

## Local development

Requirements: Docker Engine with Compose v2. Node.js 20.19+ and pnpm 12 are
only needed when developing outside Docker.

1. Copy `.env.example` to `.env`. Replace every local-only secret before using
   this stack outside a developer machine.
2. Build and start the complete stack in Docker:

   ```powershell
   docker compose --env-file .env -f infra/docker-compose.yml --profile tools run --build --rm db-migrate
   docker compose --env-file .env -f infra/docker-compose.yml up --build -d
   ```

   The compose stack includes PostgreSQL/TimescaleDB, Redis, Traccar, the API,
   and the Next.js web app. Open the dashboard at `http://localhost:3001`;
   Traccar's local administration UI is available at `http://localhost:8082`.

3. For development outside Docker, install packages and apply migrations:

   ```powershell
   pnpm install
   pnpm db:migrate
   ```

4. Start the API and web app:

   ```powershell
   pnpm dev
   ```

With `pnpm dev`, the API listens on port 3000 and the Next.js application on
port 3001. GPS protocol ports 5000–5150 are published for device testing.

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

Migrations include PostGIS/TimescaleDB-specific hypertables, RLS, grants, and
narrowly-scoped SQL functions in addition to generated Drizzle DDL. Review
generated migrations and preserve these policies when changing the schema.

## Production checklist

Use managed PostgreSQL/TimescaleDB and Redis with backups, TLS, monitoring,
and network restrictions. Rotate the example passwords, use a randomly
generated JWT and Traccar token, configure real Stripe and SIM-provider
credentials, pin container image digests, and deploy a production map tile
provider. The included Compose stack and Dockerfiles are for local development;
harden and adapt them to the target environment before production deployment.

## Architecture technique détaillée

### Applications et responsabilités

| Composant | Responsabilités principales |
| --- | --- |
| `apps/web` — Next.js App Router | Connexion, tableau de flotte, carte MapLibre, dessin des géozones, gestion de marque blanche et parcours de facturation. Le middleware résout le domaine avant de transmettre les variables de marque à l’application. |
| `apps/api` — NestJS | API REST, JWT/RBAC, ingestion Traccar, traitements BullMQ, requêtes tenant-aware, Socket.IO, Stripe Connect, cycle de vie SIM et résolution de marque. |
| `packages/database` | Schéma Drizzle, migrations PostgreSQL, fonctions SQL ciblées, Row-Level Security, index spatiaux et configuration TimescaleDB. |
| `packages/shared-types` | Types et schémas Zod réutilisés pour valider les positions et les contrats échangés entre les applications. |
| `infra/` | Docker Compose de développement pour PostgreSQL/TimescaleDB, Redis et Traccar headless. L’API et l’application web sont lancées ou déployées séparément. |

### Architecture logique

```mermaid
flowchart LR
  GPS[Terminaux GPS] -->|Protocoles matériels| TR[Traccar]
  TR -->|POST JSON authentifié| ING[API NestJS<br/>Ingestion]
  WEB[Next.js<br/>Dashboard + MapLibre] <-->|REST + Socket.IO| API[API NestJS]
  ING -->|Jobs GPS| Q[BullMQ]
  ING -->|Cache dernière position<br/>Pub/Sub tenant-scoped| REDIS[(Redis)]
  Q --> WORKER[PositionProcessor]
  WORKER -->|Transaction avec contexte tenant| DB[(PostgreSQL 16<br/>PostGIS + TimescaleDB)]
  WORKER -->|Alertes et positions| REDIS
  REDIS -->|Événements d'organisation| WS[TrackingGateway<br/>Socket.IO + Redis Adapter]
  WS --> WEB
  STRIPE[Stripe Connect] -->|Webhooks signés| BILL[API Billing]
  BILL --> SIM[Fournisseur SIM]
  BILL --> DB
  BRAND[Middleware de domaine] -->|Résolution de marque| API
```

### Hiérarchie des tenants et objets

Un reseller porte la marque blanche et la configuration Stripe Connect. Chaque
organisation représente une flotte cliente; les utilisateurs, appareils,
actifs et géozones sont rattachés au périmètre de cette organisation.

```mermaid
erDiagram
  RESELLER ||--o{ ORGANIZATION : "gère"
  RESELLER ||--o{ USER : "porte"
  ORGANIZATION ||--o{ USER : "autorise"
  ORGANIZATION o|--o{ DEVICE : "attribue"
  ORGANIZATION ||--o{ ASSET : "regroupe"
  ORGANIZATION ||--o{ GEOFENCE : "définit"
  DEVICE o|--o| ASSET : "peut équiper"
  DEVICE ||--o{ POSITION : "émet"
  DEVICE ||--o{ DEVICE_EVENT : "génère"
  DEVICE ||--o{ GEOFENCE_EVENT : "traverse"
  GEOFENCE ||--o{ GEOFENCE_EVENT : "déclenche"

  RESELLER {
    uuid id
    string company_name
    string custom_domain
    json branding_config
    string stripe_connect_account_id
  }
  ORGANIZATION {
    uuid id
    uuid reseller_id
    string billing_email
    enum subscription_status
  }
  USER {
    uuid id
    uuid reseller_id
    uuid organization_id
    enum role
  }
  DEVICE {
    uuid id
    uuid reseller_id
    uuid organization_id
    string imei
    string iccid
    enum sim_status
    geography last_location
  }
  ASSET {
    uuid id
    uuid organization_id
    uuid device_id
    enum asset_type
  }
  GEOFENCE {
    uuid id
    uuid organization_id
    geography polygon
  }
  POSITION {
    timestamptz time
    uuid device_id
    geography location
    float speed_kmh
    json raw_attributes
  }
```

**Rôles utilisateur :** `ADMIN`, `MANAGER`, `VIEWER`.

**Types d’actifs :** `VEHICLE`, `TRAILER`, `EBIKE`, `EQUIPMENT`, `PERSON`.

**États SIM :** `INVENTORY`, `ACTIVE`, `SUSPENDED`.

**Événements de géozone :** `ENTER`, `EXIT`.

Les positions sont stockées dans une hypertable TimescaleDB partitionnée par
tranches d’un jour. La RLS native est conservée sur cette table; la compression
columnstore TimescaleDB est désactivée, car elle est incompatible avec la RLS
dans la version testée (2.32.2). Les géozones sont de type
`GEOGRAPHY(Polygon, 4326)` avec index GiST. La détection utilise PostGIS
`ST_Covers`.

### Pipeline d’ingestion GPS

```mermaid
sequenceDiagram
  participant D as Appareil GPS
  participant T as Traccar
  participant I as API Ingestion
  participant R as Redis
  participant Q as BullMQ
  participant W as PositionProcessor
  participant DB as PostgreSQL/PostGIS
  participant S as Socket.IO

  D->>T: Position ou événement protocolaire
  T->>I: POST /api/v1/ingestion/traccar + Bearer
  I->>I: Vérifie le token et valide le payload avec Zod
  I->>DB: Résout le device Traccar et son tenant
  I->>I: Refuse les devices inconnus ou les SIM non actives
  I->>Q: Enfile un job déterministe par appareil
  I->>R: Met en cache la dernière position et publie position.received
  Q->>W: Traite le batch
  W->>R: Prend un verrou par appareil
  W->>DB: Transaction tenant-aware, positions et événements
  W->>DB: Met à jour l’état du device et calcule les transitions ST_Covers
  W->>R: Publie position.updated et geofence.alert
  R->>S: Diffuse vers la room de l’organisation
```

Les positions sont normalisées (vitesse en km/h), écrites par lots et
dédupliquées sur la clé `(time, device_id)`. Le worker compare les horodatages
avant de remplacer le dernier état du device. Les transitions de géozone sont
persistées avant leur publication.

### Authentification, isolation et temps réel

1. L’API authentifie les requêtes avec un JWT et applique les rôles requis sur
   les routes.
2. `DatabaseService.withTenant()` ouvre une transaction et définit localement
   `app.current_reseller_id` et `app.current_organization_id`.
3. Les policies PostgreSQL RLS filtrent les lignes selon le reseller courant;
   les positions sont isolées à travers leur appareil propriétaire.
4. Les sockets valident le JWT au handshake et rejoignent uniquement la room
   `organization:{organizationId}`. L’adapter Redis permet de partager ces
   rooms entre plusieurs instances API.

Événements temps réel principaux : `position.received`,
`position.updated` et `geofence.alert`. Les appels de résolution Traccar,
Stripe et de marque publique exposent des fonctions SQL étroitement limitées
aux données nécessaires aux intégrations.

### Abonnement Stripe et cycle de vie SIM

```mermaid
flowchart LR
  CHECKOUT[Checkout organisation] --> STRIPE[Stripe Connect]
  STRIPE -->|Webhook signé| API[API Billing]
  API -->|Résout le Stripe customer| ORG[(Organisation)]
  API -->|invoice.paid| ACTIVE[Abonnement ACTIVE<br/>SIM ACTIVE]
  API -->|payment_failed / deleted| SUSPENDED[PAST_DUE ou CANCELED<br/>SIM SUSPENDED]
  ACTIVE --> PROVIDER[SimProviderService]
  SUSPENDED --> PROVIDER
  PROVIDER --> ICCID[API du fournisseur SIM<br/>activation / suspension ICCID]
```

Le webhook vérifie la signature Stripe et valide les champs utiles avant la
mise à jour. L’adaptateur SIM envoie une clé `Idempotency-Key` par événement
et action appareil. Une indisponibilité du fournisseur renvoie une erreur afin
que Stripe puisse réessayer; seuls les appareils avec ICCID sont concernés.

### Frontend et résolution de marque

Le middleware Next.js lit l’en-tête `Host`, demande à l’API la configuration
publique du reseller et transmet l’identifiant, le nom, le logo et la couleur
au fournisseur de marque côté interface. Le dashboard utilise les routes REST
pour charger les appareils, actifs et géozones; Socket.IO applique les
positions et alertes en direct. MapLibre affiche les appareils et polygones,
et les outils de dessin sont réservés aux rôles autorisés.

### Frontière de déploiement et validation

Le Docker Compose fourni est destiné au développement local : il démarre
PostgreSQL/TimescaleDB, Redis et Traccar, mais ne conteneurise pas NestJS ni
Next.js. En production, utiliser des services managés ou correctement
exploités, TLS, sauvegardes, monitoring, secrets rotatifs, images épinglées et
un fournisseur de tuiles adapté au trafic.

Le build workspace, les contrôles TypeScript, les tests ciblés de normalisation
API et l’audit des dépendances ont été exécutés. Les migrations, Redis,
Traccar, Stripe et le fournisseur SIM nécessitent encore une validation
d’intégration avec leurs services réels.
