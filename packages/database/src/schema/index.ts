import {
  boolean,
  customType,
  decimal,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

// The migration applies PostGIS Point/Polygon typmods to these geography columns.
const geographyPoint = customType<{ data: string; driverData: string }>({
  dataType: () => 'geography',
});

const geographyPolygon = customType<{ data: string; driverData: string }>({
  dataType: () => 'geography',
});

export const userRole = pgEnum('user_role', ['ADMIN', 'MANAGER', 'VIEWER']);
export const simStatus = pgEnum('sim_status', ['INVENTORY', 'ACTIVE', 'SUSPENDED']);
export const assetType = pgEnum('asset_type', [
  'VEHICLE',
  'TRAILER',
  'EBIKE',
  'EQUIPMENT',
  'PERSON',
]);
export const subscriptionStatus = pgEnum('subscription_status', [
  'TRIAL',
  'ACTIVE',
  'PAST_DUE',
  'CANCELED',
]);
export const geofenceEventType = pgEnum('geofence_event_type', ['ENTER', 'EXIT']);

export const resellers = pgTable(
  'resellers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyName: varchar('company_name', { length: 150 }).notNull(),
    customDomain: varchar('custom_domain', { length: 255 }),
    brandingConfig: jsonb('branding_config')
      .$type<{ primary_color: string; logo_url: string }>()
      .notNull()
      .default({ primary_color: '#0F172A', logo_url: '' }),
    stripeConnectAccountId: varchar('stripe_connect_account_id', { length: 100 }),
    commissionRate: decimal('commission_rate', { precision: 5, scale: 2 })
      .notNull()
      .default('10.00'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('resellers_custom_domain_unique').on(table.customDomain)],
);

export const organizations = pgTable(
  'organizations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    resellerId: uuid('reseller_id')
      .notNull()
      .references(() => resellers.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 150 }).notNull(),
    billingEmail: varchar('billing_email', { length: 255 }).notNull(),
    stripeCustomerId: varchar('stripe_customer_id', { length: 100 }),
    subscriptionStatus: subscriptionStatus('subscription_status')
      .notNull()
      .default('TRIAL'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('organizations_id_reseller_unique').on(table.id, table.resellerId),
    unique('organizations_stripe_customer_id_unique').on(table.stripeCustomerId),
    index('organizations_reseller_idx').on(table.resellerId),
  ],
);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    resellerId: uuid('reseller_id')
      .notNull()
      .references(() => resellers.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id').notNull(),
    email: varchar('email', { length: 255 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    role: userRole('role').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('users_reseller_email_unique').on(table.resellerId, table.email),
    foreignKey({
      name: 'users_organization_reseller_fk',
      columns: [table.organizationId, table.resellerId],
      foreignColumns: [organizations.id, organizations.resellerId],
    }).onDelete('cascade'),
    index('users_organization_idx').on(table.organizationId),
  ],
);

export const devices = pgTable(
  'devices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    resellerId: uuid('reseller_id')
      .notNull()
      .references(() => resellers.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id'),
    traccarDeviceId: integer('traccar_device_id'),
    imei: varchar('imei', { length: 20 }).notNull(),
    iccid: varchar('iccid', { length: 25 }),
    simStatus: simStatus('sim_status').notNull().default('INVENTORY'),
    protocol: varchar('protocol', { length: 50 }).notNull(),
    modelName: varchar('model_name', { length: 100 }),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    lastLocation: geographyPoint('last_location'),
    lastBatteryLevel: smallint('last_battery_level'),
    ingestTokenHash: text('ingest_token_hash'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('devices_imei_unique').on(table.imei),
    unique('devices_iccid_unique').on(table.iccid),
    unique('devices_traccar_id_unique').on(table.traccarDeviceId),
    unique('devices_id_reseller_unique').on(table.id, table.resellerId),
    unique('devices_id_reseller_org_unique').on(
      table.id,
      table.resellerId,
      table.organizationId,
    ),
    foreignKey({
      name: 'devices_organization_reseller_fk',
      columns: [table.organizationId, table.resellerId],
      foreignColumns: [organizations.id, organizations.resellerId],
    }).onDelete('cascade'),
    index('devices_organization_idx').on(table.organizationId),
  ],
);

export const assets = pgTable(
  'assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    resellerId: uuid('reseller_id')
      .notNull()
      .references(() => resellers.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id').notNull(),
    deviceId: uuid('device_id'),
    name: varchar('name', { length: 100 }).notNull(),
    assetType: assetType('asset_type').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('assets_device_unique').on(table.deviceId),
    foreignKey({
      name: 'assets_organization_reseller_fk',
      columns: [table.organizationId, table.resellerId],
      foreignColumns: [organizations.id, organizations.resellerId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'assets_device_reseller_org_fk',
      columns: [table.deviceId, table.resellerId, table.organizationId],
      foreignColumns: [devices.id, devices.resellerId, devices.organizationId],
    }),
    index('assets_organization_idx').on(table.organizationId),
  ],
);

export const geofences = pgTable(
  'geofences',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    resellerId: uuid('reseller_id')
      .notNull()
      .references(() => resellers.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id').notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    area: geographyPolygon('area').notNull(),
    alertOnEnter: boolean('alert_on_enter').notNull().default(true),
    alertOnExit: boolean('alert_on_exit').notNull().default(true),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('geofences_id_reseller_unique').on(table.id, table.resellerId),
    unique('geofences_id_reseller_org_unique').on(
      table.id,
      table.resellerId,
      table.organizationId,
    ),
    foreignKey({
      name: 'geofences_organization_reseller_fk',
      columns: [table.organizationId, table.resellerId],
      foreignColumns: [organizations.id, organizations.resellerId],
    }).onDelete('cascade'),
    index('idx_geofences_area').using('gist', table.area),
    index('geofences_organization_idx').on(table.organizationId),
  ],
);

export const positions = pgTable(
  'positions',
  {
    time: timestamp('time', { withTimezone: true }).notNull(),
    deviceId: uuid('device_id')
      .notNull()
      .references(() => devices.id, { onDelete: 'cascade' }),
    location: geographyPoint('location').notNull(),
    speedKmh: real('speed_kmh').notNull().default(0),
    heading: smallint('heading').notNull().default(0),
    altitude: real('altitude').notNull().default(0),
    ignition: boolean('ignition'),
    batteryLevel: smallint('battery_level'),
    rawAttributes: jsonb('raw_attributes')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
  },
  (table) => [
    primaryKey({ name: 'positions_time_device_pk', columns: [table.time, table.deviceId] }),
    index('idx_positions_device_time').on(table.deviceId, table.time.desc()),
  ],
);

export const geofenceEvents = pgTable(
  'geofence_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    resellerId: uuid('reseller_id')
      .notNull()
      .references(() => resellers.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id').notNull(),
    deviceId: uuid('device_id').notNull(),
    geofenceId: uuid('geofence_id').notNull(),
    eventType: geofenceEventType('event_type').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'geofence_events_organization_reseller_fk',
      columns: [table.organizationId, table.resellerId],
      foreignColumns: [organizations.id, organizations.resellerId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'geofence_events_device_reseller_org_fk',
      columns: [table.deviceId, table.resellerId, table.organizationId],
      foreignColumns: [devices.id, devices.resellerId, devices.organizationId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'geofence_events_geofence_reseller_org_fk',
      columns: [table.geofenceId, table.resellerId, table.organizationId],
      foreignColumns: [geofences.id, geofences.resellerId, geofences.organizationId],
    }).onDelete('cascade'),
    index('idx_geofence_events_org_time').on(
      table.organizationId,
      table.occurredAt.desc(),
    ),
  ],
);

export const deviceEvents = pgTable(
  'device_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    resellerId: uuid('reseller_id')
      .notNull()
      .references(() => resellers.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id').notNull(),
    deviceId: uuid('device_id').notNull(),
    traccarEventId: integer('traccar_event_id').notNull(),
    eventType: varchar('event_type', { length: 100 }).notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    rawAttributes: jsonb('raw_attributes')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('device_events_traccar_id_unique').on(
      table.deviceId,
      table.traccarEventId,
    ),
    foreignKey({
      name: 'device_events_device_reseller_org_fk',
      columns: [table.deviceId, table.resellerId, table.organizationId],
      foreignColumns: [devices.id, devices.resellerId, devices.organizationId],
    }).onDelete('cascade'),
    index('device_events_organization_time_idx').on(
      table.organizationId,
      table.occurredAt.desc(),
    ),
  ],
);

export const schema = {
  assets,
  devices,
  deviceEvents,
  geofenceEvents,
  geofences,
  organizations,
  positions,
  resellers,
  users,
};
