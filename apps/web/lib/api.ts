import { z } from 'zod';
import { normalizedPositionSchema } from '@gps-tracking/shared-types';

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000/api/v1';
export const API_ORIGIN = new URL(API_URL).origin;

export const sessionSchema = z.object({
  accessToken: z.string().min(1),
  tokenType: z.literal('Bearer'),
  expiresIn: z.string(),
  user: z.object({
    userId: z.string().uuid(),
    resellerId: z.string().uuid(),
    organizationId: z.string().uuid(),
    role: z.enum(['ADMIN', 'MANAGER', 'VIEWER']),
  }),
});

export type Session = z.infer<typeof sessionSchema>;

export interface Device {
  id: string;
  imei: string;
  protocol: string;
  modelName: string | null;
  simStatus: 'INVENTORY' | 'ACTIVE' | 'SUSPENDED';
  traccarDeviceId: number | null;
  iccid: string | null;
  lastSeenAt: string | null;
  latitude: number | null;
  longitude: number | null;
}

export interface Asset {
  id: string;
  name: string;
  assetType: 'VEHICLE' | 'TRAILER' | 'EBIKE' | 'EQUIPMENT' | 'PERSON';
  deviceId: string | null;
  imei: string | null;
}

export interface Geofence {
  id: string;
  name: string;
  area: {
    type: 'Polygon';
    coordinates: [number, number][][];
  };
  alertOnEnter: boolean;
  alertOnExit: boolean;
  isActive: boolean;
}

export interface GeofenceEvent {
  id: string;
  eventType: 'ENTER' | 'EXIT';
  occurredAt: string;
  geofenceName: string;
  imei: string;
}

export interface LivePosition {
  deviceId: string;
  position: z.infer<typeof normalizedPositionSchema>;
}

export interface LiveGeofenceAlert {
  deviceId: string;
  geofenceId: string;
  eventType: 'ENTER' | 'EXIT';
  occurredAt: string;
}

function errorMessage(body: unknown, fallback: string): string {
  if (
    typeof body === 'object' &&
    body !== null &&
    'message' in body &&
    typeof body.message === 'string'
  ) {
    return body.message;
  }
  return fallback;
}

export async function apiRequest<T>(
  path: string,
  token?: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(errorMessage(body, `Request failed (${response.status})`));
  }
  return body as T;
}

export async function login(
  resellerId: string,
  email: string,
  password: string,
): Promise<Session> {
  return sessionSchema.parse(
    await apiRequest('/auth/login', undefined, {
      method: 'POST',
      body: JSON.stringify({ resellerId, email, password }),
    }),
  );
}

export async function register(input: {
  companyName: string;
  organizationName: string;
  billingEmail: string;
  email: string;
  password: string;
}): Promise<Session> {
  return sessionSchema.parse(
    await apiRequest('/auth/register', undefined, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  );
}

export async function getDevices(token: string): Promise<Device[]> {
  return apiRequest('/devices', token);
}

export async function createDevice(
  token: string,
  input: {
    imei: string;
    protocol: string;
    traccarDeviceId?: number;
    iccid?: string;
  },
): Promise<Device> {
  return apiRequest('/devices', token, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function getAssets(token: string): Promise<Asset[]> {
  return apiRequest('/assets', token);
}

export async function getGeofences(token: string): Promise<Geofence[]> {
  return apiRequest('/geofences', token);
}

export async function getGeofenceEvents(token: string): Promise<GeofenceEvent[]> {
  return apiRequest('/geofences/events', token);
}

export async function createGeofence(
  token: string,
  input: { name: string; area: Geofence['area'] },
): Promise<Geofence> {
  return apiRequest('/geofences', token, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
