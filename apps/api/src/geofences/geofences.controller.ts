import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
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

const positionSchema = z
  .tuple([z.number().finite().min(-180).max(180), z.number().finite().min(-90).max(90)])
  .rest(z.number().finite());
const polygonSchema = z
  .object({
    type: z.literal('Polygon'),
    coordinates: z.array(z.array(positionSchema).min(4).max(10_000)).min(1).max(100),
  })
  .strict()
  .superRefine(({ coordinates }, context) => {
    for (const [ringIndex, ring] of coordinates.entries()) {
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (!first || !last || first[0] !== last[0] || first[1] !== last[1]) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Polygon rings must be closed',
          path: ['coordinates', ringIndex],
        });
      }
    }
  });
const createGeofenceSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    area: polygonSchema,
    alertOnEnter: z.boolean().optional(),
    alertOnExit: z.boolean().optional(),
  })
  .strict();

@Controller('geofences')
@UseGuards(AuthGuard)
export class GeofencesController {
  constructor(private readonly database: DatabaseService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.database.withTenant(user.resellerId, async (client) => {
      const result = await client.query(
        `SELECT id, name, ST_AsGeoJSON(area::geometry)::json AS area,
                alert_on_enter AS "alertOnEnter", alert_on_exit AS "alertOnExit",
                is_active AS "isActive"
         FROM geofences
         WHERE reseller_id = $1 AND organization_id = $2
         ORDER BY created_at DESC`,
        [user.resellerId, user.organizationId],
      );
      return result.rows;
    }, user.organizationId);
  }

  @Get('events')
  events(@CurrentUser() user: AuthenticatedUser) {
    return this.database.withTenant(user.resellerId, async (client) => {
      const result = await client.query(
        `SELECT e.id, e.event_type AS "eventType", e.occurred_at AS "occurredAt",
                g.name AS "geofenceName", d.imei
         FROM geofence_events e
         JOIN geofences g ON g.id = e.geofence_id
         JOIN devices d ON d.id = e.device_id
         WHERE e.reseller_id = $1 AND e.organization_id = $2
         ORDER BY e.occurred_at DESC
         LIMIT 100`,
        [user.resellerId, user.organizationId],
      );
      return result.rows;
    }, user.organizationId);
  }

  @Post()
  @UseGuards(RolesGuard)
  @Roles('ADMIN', 'MANAGER')
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createGeofenceSchema))
    body: z.infer<typeof createGeofenceSchema>,
  ) {
    return this.database.withTenant(user.resellerId, async (client) => {
      const validity = await client.query<{ is_valid: boolean }>(
        'SELECT ST_IsValid(ST_GeomFromGeoJSON($1)) AS is_valid',
        [JSON.stringify(body.area)],
      );
      if (!validity.rows[0]?.is_valid) {
        throw new BadRequestException('area must be a valid GeoJSON Polygon');
      }
      const result = await client.query(
        `INSERT INTO geofences
           (reseller_id, organization_id, name, area, alert_on_enter, alert_on_exit)
         VALUES ($1, $2, $3, ST_SetSRID(ST_GeomFromGeoJSON($4), 4326)::geography, $5, $6)
         RETURNING id, name, ST_AsGeoJSON(area::geometry)::json AS area,
                   alert_on_enter AS "alertOnEnter", alert_on_exit AS "alertOnExit"`,
        [
          user.resellerId,
          user.organizationId,
          body.name,
          JSON.stringify(body.area),
          body.alertOnEnter ?? true,
          body.alertOnExit ?? true,
        ],
      );
      return result.rows[0];
    }, user.organizationId);
  }
}
