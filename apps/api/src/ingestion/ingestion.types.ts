import type { NormalizedPosition, TraccarEvent } from '@gps-tracking/shared-types';

export interface TraccarDeviceContext {
  deviceId: string;
  resellerId: string;
  organizationId: string;
  traccarDeviceId: number;
  imei: string;
  protocol: string;
  simStatus: 'INVENTORY' | 'ACTIVE' | 'SUSPENDED';
}

export interface PositionJobEntry {
  traccarPositionId: number;
  position: NormalizedPosition;
}

export interface EventJobEntry {
  event: TraccarEvent;
}

export interface DeviceTelemetryJob {
  device: TraccarDeviceContext;
  positions: PositionJobEntry[];
  events: EventJobEntry[];
}
