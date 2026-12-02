import {
  Body,
  Controller,
  ConflictException,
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

const createDeviceSchema = z
  .object({
    imei: z.string().regex(/^[0-9]{14,20}$/),
    protocol: z.string().trim().min(2).max(50),
    modelName: z.string().trim().max(100).optional(),
    traccarDeviceId: z.number().int().positive().max(2_147_483_647).optional(),
    iccid: z.string().regex(/^[0-9]{10,25}$/).optional(),
  })
  .strict();

@Controller('devices')
@UseGuards(AuthGuard)
export class DevicesController {
  constructor(private readonly database: DatabaseService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.database.withTenant(user.resellerId, async (client) => {
      const result = await client.query(
        `SELECT id, imei, protocol, model_name AS "modelName", sim_status AS "simStatus",
                traccar_device_id AS "traccarDeviceId", iccid,
                last_seen_at AS "lastSeenAt",
                ST_Y(last_location::geometry) AS latitude,
                ST_X(last_location::geometry) AS longitude
         FROM devices
         WHERE reseller_id = $1 AND organization_id = $2
         ORDER BY created_at DESC`,
        [user.resellerId, user.organizationId],
      );
      return result.rows;
    }, user.organizationId);
  }

  @Post()
  @UseGuards(RolesGuard)
  @Roles('ADMIN', 'MANAGER')
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createDeviceSchema))
    body: z.infer<typeof createDeviceSchema>,
  ) {
    try {
      return await this.database.withTenant(user.resellerId, async (client) => {
        const result = await client.query(
          `INSERT INTO devices (
             reseller_id, organization_id, imei, protocol, model_name,
             traccar_device_id, iccid
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id, imei, protocol, model_name AS "modelName",
                     sim_status AS "simStatus",
                     traccar_device_id AS "traccarDeviceId", iccid`,
          [
            user.resellerId,
            user.organizationId,
            body.imei,
            body.protocol.toLowerCase(),
            body.modelName || null,
            body.traccarDeviceId ?? null,
            body.iccid ?? null,
          ],
        );
        return result.rows[0];
      }, user.organizationId);
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException(
          'This device IMEI, ICCID or Traccar device ID is already registered',
        );
      }
      throw error;
    }
  }
}
