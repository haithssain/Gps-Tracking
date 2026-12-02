import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service.js';
import { RedisService } from './redis.service.js';
import { GPS_POSITION_QUEUE } from './ingestion.constants.js';
import type {
  DeviceTelemetryJob,
  PositionJobEntry,
} from './ingestion.types.js';

interface PositionRow {
  time: Date;
  latitude: number;
  longitude: number;
  batteryLevel: number | null;
}

interface GeofenceRow {
  id: string;
  alert_on_enter: boolean;
  alert_on_exit: boolean;
  inside: boolean;
}

interface PendingGeofenceEvent {
  device_id: string;
  geofence_id: string;
  event_type: 'ENTER' | 'EXIT';
  occurred_at: string;
}

@Processor(GPS_POSITION_QUEUE, { concurrency: 10 })
export class PositionProcessor extends WorkerHost {
  constructor(
    private readonly database: DatabaseService,
    private readonly redis: RedisService,
  ) {
    super();
  }

  async process(job: Job<DeviceTelemetryJob>): Promise<void> {
    const { device, positions, events } = job.data;
    await this.redis.withDeviceLock(device.deviceId, async () => {
      await this.database.withTenant(
        device.resellerId,
        async (client) => {
          const previous = await this.getLatestPosition(client, device.deviceId);
          const insertedPositions = await this.insertPositions(
            client,
            device.deviceId,
            positions,
          );
          await this.insertDeviceEvents(client, device.deviceId, device, events);

          const newLatestPositions =
            previous === null
              ? insertedPositions
              : insertedPositions.filter(
                  ({ position }) =>
                    Date.parse(position.time) > previous.time.getTime(),
                );
          const alerts =
            newLatestPositions.length > 0
              ? await this.detectGeofenceTransitions(
                  client,
                  device.deviceId,
                  newLatestPositions,
                  previous,
                )
              : [];

          const latest = newLatestPositions.at(-1);
          if (latest) {
            await client.query(
              `UPDATE devices
               SET last_location = ST_SetSRID(
                     ST_MakePoint($1, $2), 4326
                   )::geography,
                   last_seen_at = $3,
                   last_battery_level = COALESCE($4, last_battery_level)
               WHERE id = $5
                 AND reseller_id = $6
                 AND organization_id = $7
                 AND (last_seen_at IS NULL OR last_seen_at < $3)`,
              [
                latest.position.longitude,
                latest.position.latitude,
                latest.position.time,
                latest.position.batteryLevel,
                device.deviceId,
                device.resellerId,
                device.organizationId,
              ],
            );
          }

          await this.insertGeofenceEvents(
            client,
            device.deviceId,
            device.resellerId,
            device.organizationId,
            alerts,
          );

          for (const { position } of newLatestPositions) {
            await this.redis.publishOrganizationEvent(
              device.organizationId,
              'position.updated',
              {
                deviceId: device.deviceId,
                resellerId: device.resellerId,
                position,
              },
            );
          }
          for (const alert of alerts) {
            await this.redis.publishOrganizationEvent(
              device.organizationId,
              'geofence.alert',
              {
                deviceId: device.deviceId,
                resellerId: device.resellerId,
                geofenceId: alert.geofence_id,
                eventType: alert.event_type,
                occurredAt: alert.occurred_at,
              },
            );
          }
        },
        device.organizationId,
      );
    });
  }

  private async getLatestPosition(
    client: PoolClient,
    deviceId: string,
  ): Promise<PositionRow | null> {
    const result = await client.query<PositionRow>(
      `SELECT time,
              ST_Y(location::geometry) AS latitude,
              ST_X(location::geometry) AS longitude,
              battery_level AS "batteryLevel"
       FROM positions
       WHERE device_id = $1
       ORDER BY time DESC
       LIMIT 1`,
      [deviceId],
    );
    return result.rows[0] ?? null;
  }

  private async insertPositions(
    client: PoolClient,
    deviceId: string,
    entries: PositionJobEntry[],
  ): Promise<PositionJobEntry[]> {
    if (entries.length === 0) {
      return [];
    }

    const values = entries.map(({ position }) => ({
      time: position.time,
      latitude: position.latitude,
      longitude: position.longitude,
      speed_kmh: position.speedKmh,
      heading: position.heading,
      altitude: position.altitude,
      ignition: position.ignition,
      battery_level: position.batteryLevel,
      raw_attributes: position.rawAttributes,
    }));
    const inserted = await client.query<{ time: Date }>(
      `WITH input AS (
         SELECT *
         FROM jsonb_to_recordset($2::jsonb) AS row_data(
           time timestamptz,
           latitude double precision,
           longitude double precision,
           speed_kmh real,
           heading smallint,
           altitude real,
           ignition boolean,
           battery_level smallint,
           raw_attributes jsonb
         )
       )
       INSERT INTO positions (
         time, device_id, location, speed_kmh, heading, altitude,
         ignition, battery_level, raw_attributes
       )
       SELECT input.time, $1,
              ST_SetSRID(ST_MakePoint(input.longitude, input.latitude), 4326)::geography,
              input.speed_kmh, input.heading, input.altitude,
              input.ignition, input.battery_level, input.raw_attributes
       FROM input
       ON CONFLICT (time, device_id) DO NOTHING
       RETURNING time`,
      [deviceId, JSON.stringify(values)],
    );
    const insertedTimes = new Set(
      inserted.rows.map(({ time }) => new Date(time).toISOString()),
    );
    return entries
      .filter(({ position }) => insertedTimes.has(position.time))
      .sort(
        (left, right) =>
          Date.parse(left.position.time) - Date.parse(right.position.time),
      );
  }

  private async insertDeviceEvents(
    client: PoolClient,
    deviceId: string,
    device: DeviceTelemetryJob['device'],
    entries: DeviceTelemetryJob['events'],
  ): Promise<void> {
    if (entries.length === 0) {
      return;
    }
    const values = entries.map(({ event }) => ({
      traccar_event_id: event.id,
      event_type: event.type,
      occurred_at: event.serverTime ?? new Date().toISOString(),
      raw_attributes: event.attributes,
    }));
    await client.query(
      `INSERT INTO device_events (
         reseller_id, organization_id, device_id, traccar_event_id,
         event_type, occurred_at, raw_attributes
       )
       SELECT $1, $2, $3, input.traccar_event_id,
              input.event_type, input.occurred_at, input.raw_attributes
       FROM jsonb_to_recordset($4::jsonb) AS input(
         traccar_event_id integer,
         event_type varchar(100),
         occurred_at timestamptz,
         raw_attributes jsonb
       )
       ON CONFLICT (device_id, traccar_event_id) DO NOTHING`,
      [
        device.resellerId,
        device.organizationId,
        deviceId,
        JSON.stringify(values),
      ],
    );
  }

  private async detectGeofenceTransitions(
    client: PoolClient,
    deviceId: string,
    entries: PositionJobEntry[],
    previous: PositionRow | null,
  ): Promise<PendingGeofenceEvent[]> {
    let previouslyInside = previous
      ? new Set(
          [...(await this.getGeofencesAt(client, previous.longitude, previous.latitude))]
            .filter(([, geofence]) => geofence.inside)
            .map(([geofenceId]) => geofenceId),
        )
      : new Set<string>();
    const events: PendingGeofenceEvent[] = [];

    for (const { position } of entries) {
      const current = await this.getGeofencesAt(
        client,
        position.longitude,
        position.latitude,
      );
      for (const [geofenceId, geofence] of current) {
        const wasInside = previouslyInside.has(geofenceId);
        if (!wasInside && geofence.inside && geofence.alertOnEnter) {
          events.push({
            device_id: deviceId,
            geofence_id: geofenceId,
            event_type: 'ENTER',
            occurred_at: position.time,
          });
        } else if (wasInside && !geofence.inside && geofence.alertOnExit) {
          events.push({
            device_id: deviceId,
            geofence_id: geofenceId,
            event_type: 'EXIT',
            occurred_at: position.time,
          });
        }
      }
      previouslyInside = new Set(
        [...current]
          .filter(([, geofence]) => geofence.inside)
          .map(([geofenceId]) => geofenceId),
      );
    }

    return events;
  }

  private async getGeofencesAt(
    client: PoolClient,
    longitude: number,
    latitude: number,
  ): Promise<Map<string, { inside: boolean; alertOnEnter: boolean; alertOnExit: boolean }>> {
    const result = await client.query<GeofenceRow>(
      `SELECT id, alert_on_enter, alert_on_exit,
              ST_Covers(
                area::geometry,
                ST_SetSRID(ST_MakePoint($1, $2), 4326)
              ) AS inside
       FROM geofences
       WHERE is_active = TRUE`,
      [longitude, latitude],
    );
    return new Map(
      result.rows.map((row) => [
        row.id,
        {
          inside: row.inside,
          alertOnEnter: row.alert_on_enter,
          alertOnExit: row.alert_on_exit,
        },
      ]),
    );
  }

  private async insertGeofenceEvents(
    client: PoolClient,
    deviceId: string,
    resellerId: string,
    organizationId: string,
    events: PendingGeofenceEvent[],
  ): Promise<void> {
    if (events.length === 0) {
      return;
    }
    await client.query(
      `INSERT INTO geofence_events (
         reseller_id, organization_id, device_id, geofence_id,
         event_type, occurred_at
       )
       SELECT $1, $2, event_data.device_id, event_data.geofence_id,
              event_data.event_type::geofence_event_type,
              event_data.occurred_at
       FROM jsonb_to_recordset($3::jsonb) AS event_data(
         device_id uuid,
         geofence_id uuid,
         event_type text,
         occurred_at timestamptz
       )`,
      [resellerId, organizationId, JSON.stringify(events)],
    );
  }
}
