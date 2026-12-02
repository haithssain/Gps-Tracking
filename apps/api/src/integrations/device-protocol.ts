export interface NormalizedTelemetry {
  imei: string;
  time: Date;
  latitude: number;
  longitude: number;
  speedKmh?: number;
  heading?: number;
  altitude?: number;
  ignition?: boolean;
  batteryLevel?: number;
  rawAttributes?: Record<string, unknown>;
}

export interface DeviceProtocolAdapter<TPayload = unknown> {
  readonly protocol: string;
  decode(payload: TPayload): NormalizedTelemetry[];
}
