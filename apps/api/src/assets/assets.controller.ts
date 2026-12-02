import {
  BadRequestException,
  Body,
  ConflictException,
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

const createAssetSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    assetType: z.enum(['VEHICLE', 'TRAILER', 'EBIKE', 'EQUIPMENT', 'PERSON']),
    deviceId: z.string().uuid().optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

@Controller('assets')
@UseGuards(AuthGuard)
export class AssetsController {
  constructor(private readonly database: DatabaseService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.database.withTenant(user.resellerId, async (client) => {
      const result = await client.query(
        `SELECT a.id, a.name, a.asset_type AS "assetType", a.device_id AS "deviceId",
                a.metadata, d.imei
         FROM assets a
         LEFT JOIN devices d ON d.id = a.device_id
         WHERE a.reseller_id = $1 AND a.organization_id = $2
         ORDER BY a.created_at DESC`,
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
    @Body(new ZodValidationPipe(createAssetSchema))
    body: z.infer<typeof createAssetSchema>,
  ) {
    return this.database.withTenant(user.resellerId, async (client) => {
      try {
        const result = await client.query(
          `INSERT INTO assets (reseller_id, organization_id, device_id, name, asset_type, metadata)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, name, asset_type AS "assetType", device_id AS "deviceId", metadata`,
          [
            user.resellerId,
            user.organizationId,
            body.deviceId || null,
            body.name,
            body.assetType,
            JSON.stringify(body.metadata || {}),
          ],
        );
        return result.rows[0];
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException('This device is already assigned to an asset');
        }
        if ((error as { code?: string }).code === '23503') {
          throw new BadRequestException('Device must belong to this organization');
        }
        throw error;
      }
    }, user.organizationId);
  }
}
