import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Put,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { AuthGuard } from '../common/auth.guard.js';
import { CurrentUser } from '../common/current-user.decorator.js';
import type { AuthenticatedUser } from '../common/auth.types.js';
import { Roles } from '../common/roles.decorator.js';
import { RolesGuard } from '../common/roles.guard.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { DatabaseService } from '../database/database.service.js';
import { RedisService } from '../ingestion/redis.service.js';

const brandingSettingsSchema = z
  .object({
    companyName: z.string().trim().min(2).max(150),
    customDomain: z
      .string()
      .trim()
      .toLowerCase()
      .max(253)
      .regex(
        /^(?=.{1,253}$)(?!-)[a-z0-9-]+(?<!-)(?:\.(?!-)[a-z0-9-]+(?<!-))*$/,
      )
      .or(z.literal('')),
    primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    logoUrl: z
      .string()
      .url()
      .refine((value) => value.startsWith('https://'), 'Logo URL must use HTTPS')
      .or(z.literal('')),
  })
  .strict();

@Controller('settings')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class BrandingSettingsController {
  constructor(
    private readonly database: DatabaseService,
    private readonly redis: RedisService,
  ) {}

  @Put('branding')
  async updateBranding(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(brandingSettingsSchema))
    body: z.infer<typeof brandingSettingsSchema>,
  ) {
    try {
      const result = await this.database.withTenant(
        user.resellerId,
        async (client) => {
          const current = await client.query<{ custom_domain: string | null }>(
            'SELECT custom_domain FROM resellers WHERE id = $1 FOR UPDATE',
            [user.resellerId],
          );
          const previousDomain = current.rows[0]?.custom_domain ?? null;
          const updated = await client.query(
            `UPDATE resellers
             SET company_name = $1,
                 custom_domain = $2,
                 branding_config = $3
             WHERE id = $4
             RETURNING id, company_name AS "companyName",
                       custom_domain AS "customDomain",
                       branding_config AS "brandingConfig"`,
            [
              body.companyName,
              body.customDomain || null,
              JSON.stringify({
                primary_color: body.primaryColor,
                logo_url: body.logoUrl,
              }),
              user.resellerId,
            ],
          );
          return {
            branding: updated.rows[0],
            previousDomain,
          };
        },
        user.organizationId,
      );
      if (!result.branding) {
        throw new BadRequestException('Reseller could not be found');
      }
      const domains = new Set(
        [result.previousDomain, body.customDomain || null].filter(
          (domain): domain is string => domain !== null,
        ),
      );
      await Promise.all(
        [...domains].map((domain) =>
          this.redis.deleteValue(`reseller:branding:${domain.toLowerCase()}`),
        ),
      );
      return result.branding;
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        error.code === '23505'
      ) {
        throw new ConflictException('This custom domain is already registered');
      }
      throw error;
    }
  }
}
