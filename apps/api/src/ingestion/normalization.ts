import {
  normalizedPositionSchema,
  type NormalizedPosition,
  type TraccarPosition,
} from '@gps-tracking/shared-types';

function numericAttribute(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function normalizeTraccarPosition(
  position: TraccarPosition,
): NormalizedPosition {
  const timestamp = position.fixTime ?? position.deviceTime ?? position.serverTime;
  if (!timestamp) {
    throw new Error('Traccar position must include a timestamp');
  }

  const ignition = position.attributes.ignition;
  const battery = numericAttribute(
    position.attributes.batteryLevel ?? position.attributes.battery,
  );

  return normalizedPositionSchema.parse({
    traccarDeviceId: position.deviceId,
    time: new Date(timestamp).toISOString(),
    latitude: position.latitude,
    longitude: position.longitude,
    speedKmh: Math.round(position.speed * 1.852 * 100) / 100,
    heading: Math.round(position.course),
    altitude: position.altitude ?? 0,
    ignition: typeof ignition === 'boolean' ? ignition : null,
    batteryLevel:
      battery !== null && Number.isInteger(battery) && battery >= 0 && battery <= 100
        ? battery
        : null,
    rawAttributes: position.attributes,
  });
}
