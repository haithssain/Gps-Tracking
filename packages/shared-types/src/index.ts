import { z } from 'zod';

const traccarDate = z.string().datetime({ offset: true });

export const traccarPositionSchema = z
  .object({
    id: z.number().int().positive(),
    deviceId: z.number().int().positive(),
    protocol: z.string().max(50).optional(),
    serverTime: traccarDate.optional(),
    deviceTime: traccarDate.optional(),
    fixTime: traccarDate.optional(),
    valid: z.boolean(),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    altitude: z.number().finite().optional(),
    speed: z.number().finite().min(0).max(1000),
    course: z.number().finite().min(0).max(360),
    accuracy: z.number().finite().nonnegative().optional(),
    attributes: z.record(z.string(), z.unknown()).default({}),
  })
  .refine((value) => value.fixTime || value.deviceTime || value.serverTime, {
    message: 'A position timestamp is required',
    path: ['fixTime'],
  });

export const traccarEventSchema = z.object({
  id: z.number().int().positive(),
  deviceId: z.number().int().positive(),
  type: z.string().min(1).max(100),
  serverTime: traccarDate.optional(),
  positionId: z.number().int().positive().optional(),
  geofenceId: z.number().int().positive().optional(),
  attributes: z.record(z.string(), z.unknown()).default({}),
});

export const traccarWebhookSchema = z.union([
  traccarPositionSchema,
  traccarEventSchema,
  z.array(z.union([traccarPositionSchema, traccarEventSchema])).min(1).max(500),
]);

export const normalizedPositionSchema = z.object({
  traccarDeviceId: z.number().int().positive(),
  time: traccarDate,
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  speedKmh: z.number().finite().min(0).max(1852),
  heading: z.number().int().min(0).max(360),
  altitude: z.number().finite(),
  ignition: z.boolean().nullable(),
  batteryLevel: z.number().int().min(0).max(100).nullable(),
  rawAttributes: z.record(z.string(), z.unknown()),
});

export const deviceSchema = z.object({
  id: z.string().uuid(),
  resellerId: z.string().uuid(),
  organizationId: z.string().uuid(),
  imei: z.string(),
  protocol: z.string(),
  simStatus: z.enum(['INVENTORY', 'ACTIVE', 'SUSPENDED']),
});

export const assetSchema = z.object({
  id: z.string().uuid(),
  resellerId: z.string().uuid(),
  organizationId: z.string().uuid(),
  deviceId: z.string().uuid().nullable(),
  name: z.string(),
  assetType: z.enum(['VEHICLE', 'TRAILER', 'EBIKE', 'EQUIPMENT', 'PERSON']),
  metadata: z.record(z.string(), z.unknown()),
});

export const geofenceSchema = z.object({
  id: z.string().uuid(),
  resellerId: z.string().uuid(),
  organizationId: z.string().uuid(),
  name: z.string(),
  area: z.object({
    type: z.literal('Polygon'),
    coordinates: z.array(z.array(z.tuple([z.number(), z.number()]))),
  }),
  alertOnEnter: z.boolean(),
  alertOnExit: z.boolean(),
});

export const resellerConfigSchema = z.object({
  id: z.string().uuid(),
  companyName: z.string(),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  logoUrl: z.string().url().or(z.literal('')),
});

export type TraccarPosition = z.infer<typeof traccarPositionSchema>;
export type TraccarEvent = z.infer<typeof traccarEventSchema>;
export type NormalizedPosition = z.infer<typeof normalizedPositionSchema>;
export type Device = z.infer<typeof deviceSchema>;
export type Asset = z.infer<typeof assetSchema>;
export type Geofence = z.infer<typeof geofenceSchema>;
export type ResellerConfig = z.infer<typeof resellerConfigSchema>;
