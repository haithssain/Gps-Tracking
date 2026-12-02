import { Module } from '@nestjs/common';
import { AssetsController } from './assets/assets.controller.js';
import { AuthModule } from './auth/auth.module.js';
import { DatabaseModule } from './database/database.module.js';
import { DevicesController } from './devices/devices.controller.js';
import { GeofencesController } from './geofences/geofences.controller.js';
import { HealthController } from './health.controller.js';
import { IngestionModule } from './ingestion/ingestion.module.js';
import { PositionsController } from './positions/positions.controller.js';
import { BillingModule } from './billing/billing.module.js';
import { TrackingModule } from './tracking/tracking.module.js';
import { BrandingModule } from './branding/branding.module.js';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    IngestionModule,
    TrackingModule,
    BillingModule,
    BrandingModule,
  ],
  controllers: [
    AssetsController,
    DevicesController,
    GeofencesController,
    HealthController,
    PositionsController,
  ],
})
export class AppModule {}
