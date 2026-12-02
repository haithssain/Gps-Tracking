import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { IngestionModule } from '../ingestion/ingestion.module.js';
import { BrandingSettingsController } from './branding-settings.controller.js';
import { PublicBrandingController } from './public-branding.controller.js';

@Module({
  imports: [AuthModule, DatabaseModule, IngestionModule],
  controllers: [BrandingSettingsController, PublicBrandingController],
})
export class BrandingModule {}
