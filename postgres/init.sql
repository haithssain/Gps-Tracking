-- ============================================================================
-- 1. EXTENSIONS REQUISES
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "postgis";
CREATE EXTENSION IF NOT EXISTS "timescaledb";

-- ============================================================================
-- 2. HIÉRARCHIE MULTI-TENANT (REVENDEURS -> ORGANISATIONS -> UTILISATEURS)
-- ============================================================================

-- Les revendeurs White-Label (vos clients B2B directs)
CREATE TABLE resellers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_name VARCHAR(150) NOT NULL,
    custom_domain VARCHAR(255) UNIQUE, -- ex: tracking.client-auto.ca
    branding_config JSONB DEFAULT '{"primary_color": "#0F172A", "logo_url": ""}',
    stripe_connect_account_id VARCHAR(100) UNIQUE,
    commission_rate DECIMAL(5,2) DEFAULT 10.00, -- % prélevé sur les abonnements
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Les clients finaux (Entreprises de flotte ou familles)
CREATE TABLE organizations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    reseller_id UUID NOT NULL REFERENCES resellers(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    billing_email VARCHAR(255) NOT NULL,
    stripe_customer_id VARCHAR(100),
    subscription_status VARCHAR(30) DEFAULT 'TRIAL', -- TRIAL, ACTIVE, PAST_DUE, CANCELED
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Les utilisateurs finaux avec rôles
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    reseller_id UUID NOT NULL REFERENCES resellers(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    email VARCHAR(255) NOT NULL,
    password_hash TEXT NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('ADMIN', 'MANAGER', 'VIEWER')),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (reseller_id, email) -- Un email peut exister chez deux revendeurs différents
);

-- ============================================================================
-- 3. MATÉRIEL (TRACEURS & SIM) ET OBJETS SURVEILLÉS
-- ============================================================================

CREATE TABLE devices (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    reseller_id UUID NOT NULL REFERENCES resellers(id) ON DELETE CASCADE,
    organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
    imei VARCHAR(20) UNIQUE NOT NULL,
    iccid VARCHAR(25) UNIQUE, -- Numéro de carte SIM
    sim_status VARCHAR(20) DEFAULT 'INVENTORY' CHECK (sim_status IN ('INVENTORY', 'ACTIVE', 'SUSPENDED')),
    protocol VARCHAR(50) NOT NULL, -- ex: teltonika, queclink, sinotrack
    model_name VARCHAR(100),
    last_seen_at TIMESTAMPTZ,
    last_location GEOGRAPHY(Point, 4326), -- Cache de la dernière position connue
    last_battery_level SMALLINT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE assets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    reseller_id UUID NOT NULL REFERENCES resellers(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    device_id UUID UNIQUE REFERENCES devices(id) ON DELETE SET NULL,
    name VARCHAR(100) NOT NULL, -- ex: "Camion Ford F-150 #04"
    asset_type VARCHAR(30) NOT NULL CHECK (asset_type IN ('VEHICLE', 'TRAILER', 'EBIKE', 'EQUIPMENT', 'PERSON')),
    metadata JSONB DEFAULT '{}', -- plaque, NIV, couleur, photo_url
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================================
-- 4. GEOFENCING (ZONES GÉOGRAPHIQUES)
-- ============================================================================

CREATE TABLE geofences (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    reseller_id UUID NOT NULL REFERENCES resellers(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    area GEOGRAPHY(Polygon, 4326) NOT NULL, -- Polygone GPS haute précision
    alert_on_enter BOOLEAN DEFAULT TRUE,
    alert_on_exit BOOLEAN DEFAULT TRUE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Index spatial ultra-rapide pour vérifier instantanément si un point est dans une zone
CREATE INDEX idx_geofences_area ON geofences USING GIST (area);

-- ============================================================================
-- 5. HISTORIQUE GPS (HYPERTABLE TIMESCALEDB)
-- ============================================================================

CREATE TABLE positions (
    time TIMESTAMPTZ NOT NULL,
    device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    location GEOGRAPHY(Point, 4326) NOT NULL,
    speed_kmh REAL DEFAULT 0,
    heading SMALLINT DEFAULT 0,
    altitude REAL DEFAULT 0,
    ignition BOOLEAN,
    battery_level SMALLINT,
    raw_attributes JSONB DEFAULT '{}' -- Température, niveau carburant, RSSI, etc.
);

-- Transformation en Hypertable partitionnée par tranches de 1 jour
SELECT create_hypertable('positions', 'time', chunk_time_interval => INTERVAL '1 day');

-- Index optimisé pour rejouer le trajet d'un véhicule sur une période donnée
CREATE INDEX idx_positions_device_time ON positions (device_id, time DESC);

-- Politique de compression automatique après 7 jours (réduit l'espace disque de ~90%)
ALTER TABLE positions SET (
    timescaledb.compress,
    timescaledb.compress_segmentby = 'device_id'
);
SELECT add_compression_policy('positions', INTERVAL '7 days');

-- ============================================================================
-- 6. ISOLATION MULTI-TENANT (ROW-LEVEL SECURITY)
-- ============================================================================

ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE geofences ENABLE ROW LEVEL SECURITY;

-- Exemple de politique : le backend injecte SET app.current_reseller_id = '...' à chaque requête
CREATE POLICY tenant_isolation_devices ON devices
    USING (reseller_id = current_setting('app.current_reseller_id', TRUE)::UUID);

CREATE POLICY tenant_isolation_assets ON assets
    USING (reseller_id = current_setting('app.current_reseller_id', TRUE)::UUID);
