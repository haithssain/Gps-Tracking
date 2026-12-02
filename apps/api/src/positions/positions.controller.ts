import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { AuthGuard } from '../common/auth.guard.js';
import { CurrentUser } from '../common/current-user.decorator.js';
import { AuthenticatedUser } from '../common/auth.types.js';
import { Roles } from '../common/roles.decorator.js';
import { RolesGuard } from '../common/roles.guard.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { DatabaseService } from '../database/database.service.js';

const recordPositionSchema = z
  .object({
    deviceId: z.string().uuid(),
    time: z.string().datetime({ offset: true }),
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
    speedKmh: z.number().finite().min(0).max(500).optional(),
    heading: z.number().int().min(0).max(360).optional(),
    altitude: z.number().finite().optional(),
    ignition: z.boolean().optional(),
    batteryLevel: z.number().int().min(0).max(100).optional(),
    rawAttributes: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

const historyQuerySchema = z
  .object({
    deviceId: z.string().uuid(),
    from: z.string().datetime({ offset: true }).optional(),
    to: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

@Controller('positions')
@UseGuards(AuthGuard)
export class PositionsController {
  constructor(private readonly database: DatabaseService) {}

  @Post()
  @UseGuards(RolesGuard)
  @Roles('ADMIN', 'MANAGER')
  record(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(recordPositionSchema))
    body: z.infer<typeof recordPositionSchema>,
  ) {
    const time = new Date(body.time);
    if (Number.isNaN(time.getTime()) || time.getTime() > Date.now() + 5 * 60_000) {
      throw new BadRequestException('Position time is invalid or too far in the future');
    }

    return this.database.withTenant(user.resellerId, async (client) => {
      const device = await client.query<{ id: string; last_seen_at: Date | null }>(
        `SELECT id, last_seen_at FROM devices
         WHERE id = $1 AND reseller_id = $2 AND organization_id = $3
         FOR UPDATE`,
        [body.deviceId, user.resellerId, user.organizationId],
      );
      const lockedDevice = device.rows[0];
      if (!lockedDevice) {
        throw new BadRequestException('Device not found in this organization');
      }
      const isLatestPosition =
        !lockedDevice.last_seen_at ||
        time.getTime() > new Date(lockedDevice.last_seen_at).getTime();

      const transitions = await client.query<{
        id: string;
        event_type: 'ENTER' | 'EXIT';
      }>(
        `SELECT g.id,
                CASE
                  WHEN NOT COALESCE(ST_Covers(g.area::geometry, d.last_location::geometry), FALSE)
                    THEN 'ENTER'
                  ELSE 'EXIT'
                END AS event_type
         FROM geofences g
         JOIN devices d ON d.id = $3
         WHERE g.reseller_id = $1 AND g.organization_id = $2 AND g.is_active
           AND $6::boolean
           AND ST_Covers(
             g.area::geometry,
             ST_SetSRID(ST_MakePoint($4, $5), 4326)
           ) <> COALESCE(ST_Covers(g.area::geometry, d.last_location::geometry), FALSE)
           AND (
             (NOT COALESCE(ST_Covers(g.area::geometry, d.last_location::geometry), FALSE) AND g.alert_on_enter)
             OR (COALESCE(ST_Covers(g.area::geometry, d.last_location::geometry), FALSE) AND g.alert_on_exit)
           )`,
        [
          user.resellerId,
          user.organizationId,
          body.deviceId,
          body.longitude,
          body.latitude,
          isLatestPosition,
        ],
      );

      const position = await client.query(
        `INSERT INTO positions
           (time, device_id, location, speed_kmh, heading, altitude, ignition, battery_level, raw_attributes)
         VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326)::geography,
                 $5, $6, $7, $8, $9, $10)
         RETURNING time`,
        [
          time.toISOString(),
          body.deviceId,
          body.longitude,
          body.latitude,
          body.speedKmh ?? 0,
          body.heading ?? 0,
          body.altitude ?? 0,
          body.ignition ?? null,
          body.batteryLevel ?? null,
          JSON.stringify(body.rawAttributes || {}),
        ],
      );

      await client.query(
        `UPDATE devices
         SET last_seen_at = $1,
             last_location = ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography,
             last_battery_level = $4
         WHERE id = $5 AND reseller_id = $6 AND organization_id = $7
           AND (last_seen_at IS NULL OR last_seen_at < $1)`,
        [
          time.toISOString(),
          body.longitude,
          body.latitude,
          body.batteryLevel ?? null,
          body.deviceId,
          user.resellerId,
          user.organizationId,
        ],
      );
      for (const transition of transitions.rows) {
        await client.query(
          `INSERT INTO geofence_events
             (reseller_id, organization_id, device_id, geofence_id, event_type, occurred_at)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            user.resellerId,
            user.organizationId,
            body.deviceId,
            transition.id,
            transition.event_type,
            time.toISOString(),
          ],
        );
      }
      return {
        deviceId: body.deviceId,
        time: position.rows[0].time,
        geofenceEvents: transitions.rows.map((row) => row.event_type),
      };
    }, user.organizationId);
  }

  @Get(':deviceId')
  history(
    @CurrentUser() user: AuthenticatedUser,
    @Param('deviceId') deviceId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const parsed = historyQuerySchema.safeParse({ deviceId, from, to });
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Use a valid device id and ISO 8601 time range',
        issues: parsed.error.issues,
      });
    }
    const end = to ? new Date(to) : new Date();
    const start = from ? new Date(from) : new Date(end.getTime() - 7 * 86400_000);
    if (
      start >= end ||
      end.getTime() - start.getTime() > 90 * 86400_000
    ) {
      throw new BadRequestException('Use a valid device id and a time range up to 90 days');
    }

    return this.database.withTenant(user.resellerId, async (client) => {
      const result = await client.query(
        `SELECT p.time, ST_Y(p.location::geometry) AS latitude,
                ST_X(p.location::geometry) AS longitude, p.speed_kmh AS "speedKmh",
                p.heading, p.altitude, p.ignition, p.battery_level AS "batteryLevel"
         FROM positions p
         JOIN devices d ON d.id = p.device_id
         WHERE p.device_id = $1 AND d.reseller_id = $2
           AND d.organization_id = $3 AND p.time >= $4 AND p.time <= $5
         ORDER BY p.time DESC
         LIMIT 10000`,
        [deviceId, user.resellerId, user.organizationId, start.toISOString(), end.toISOString()],
      );
      return result.rows;
    }, user.organizationId);
  }
}
