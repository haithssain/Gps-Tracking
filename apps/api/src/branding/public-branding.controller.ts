import {
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Query,
} from '@nestjs/common';
import { resellerConfigSchema } from '@gps-tracking/shared-types';
import { z } from 'zod';
import { DatabaseService } from '../database/database.service.js';
import { RedisService } from '../ingestion/redis.service.js';

interface BrandingRow {
  id: string;
  company_name: string;
  branding_config: { primary_color?: unknown; logo_url?: unknown };
}

const hostSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .regex(/^[a-z0-9.-]+(?::\d{1,5})?$/i);

@Controller('public')
export class PublicBrandingController {
  constructor(
    private readonly database: DatabaseService,
    private readonly redis: RedisService,
  ) {}

  @Get('branding')
  async getBranding(@Query('host') host: string | undefined) {
    const parsedHost = hostSchema.safeParse(host);
    if (!parsedHost.success) {
      throw new BadRequestException('A valid host is required');
    }
    const hostname = parsedHost.data.replace(/:\d+$/, '').toLowerCase();
    const cacheKey = `reseller:branding:${hostname}`;
    const cached = await this.redis.getValue(cacheKey);
    if (cached !== null) {
      const value: unknown = JSON.parse(cached);
      if (value === null) {
        throw new NotFoundException('No reseller is configured for this domain');
      }
      return resellerConfigSchema.parse(value);
    }

    const result = await this.database.query<BrandingRow>(
      `SELECT id, company_name, branding_config
       FROM public.resolve_reseller_branding($1)`,
      [hostname],
    );
    const reseller = result.rows[0];
    if (!reseller) {
      await this.redis.setValue(cacheKey, 'null', 60);
      throw new NotFoundException('No reseller is configured for this domain');
    }

    const branding = resellerConfigSchema.parse({
      id: reseller.id,
      companyName: reseller.company_name,
      primaryColor: reseller.branding_config.primary_color,
      logoUrl: reseller.branding_config.logo_url,
    });
    await this.redis.setValue(cacheKey, JSON.stringify(branding), 300);
    return branding;
  }
}
