import { Module } from '@nestjs/common';
import { IngestionModule } from '../ingestion/ingestion.module.js';
import { TrackingGateway } from './tracking.gateway.js';

@Module({
  imports: [IngestionModule],
  providers: [TrackingGateway],
})
export class TrackingModule {}
