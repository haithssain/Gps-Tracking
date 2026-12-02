import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { DatabaseModule } from '../database/database.module.js';
import { GPS_POSITION_QUEUE } from './ingestion.constants.js';
import { IngestionController } from './ingestion.controller.js';
import { PositionProcessor } from './position.processor.js';
import { RedisService } from './redis.service.js';

function redisConnection() {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) {
    throw new Error('REDIS_URL is required');
  }
  const parsed = new URL(redisUrl);
  const database = parsed.pathname.slice(1);
  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 6379,
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    db: database ? Number(database) : 0,
    tls: parsed.protocol === 'rediss:' ? {} : undefined,
    maxRetriesPerRequest: null,
  };
}

@Module({
  imports: [
    DatabaseModule,
    BullModule.forRoot({ connection: redisConnection() }),
    BullModule.registerQueue({
      name: GPS_POSITION_QUEUE,
      defaultJobOptions: {
        attempts: 8,
        backoff: { type: 'exponential', delay: 1_000 },
        removeOnComplete: { age: 3_600, count: 10_000 },
        removeOnFail: { age: 604_800, count: 1_000 },
      },
    }),
  ],
  controllers: [IngestionController],
  providers: [PositionProcessor, RedisService],
  exports: [RedisService],
})
export class IngestionModule {}
