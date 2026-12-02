import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { traccarPositionSchema } from '@gps-tracking/shared-types';
import { normalizeTraccarPosition } from './normalization.js';

describe('normalizeTraccarPosition', () => {
  it('converts knots to km/h and selects device telemetry attributes', () => {
    const position = traccarPositionSchema.parse({
      id: 21,
      deviceId: 7,
      valid: true,
      fixTime: '2026-01-02T03:04:05.000Z',
      latitude: 46.5,
      longitude: -72.25,
      speed: 10,
      course: 89.6,
      attributes: { ignition: true, batteryLevel: 82 },
    });

    assert.deepEqual(normalizeTraccarPosition(position), {
      traccarDeviceId: 7,
      time: '2026-01-02T03:04:05.000Z',
      latitude: 46.5,
      longitude: -72.25,
      speedKmh: 18.52,
      heading: 90,
      altitude: 0,
      ignition: true,
      batteryLevel: 82,
      rawAttributes: { ignition: true, batteryLevel: 82 },
    });
  });

  it('keeps malformed optional telemetry unset', () => {
    const position = traccarPositionSchema.parse({
      id: 22,
      deviceId: 7,
      valid: true,
      serverTime: '2026-01-02T03:04:05.000Z',
      latitude: 46.5,
      longitude: -72.25,
      speed: 0,
      course: 0,
      attributes: { ignition: 'unknown', batteryLevel: 101 },
    });

    const normalized = normalizeTraccarPosition(position);
    assert.equal(normalized.ignition, null);
    assert.equal(normalized.batteryLevel, null);
  });
});
