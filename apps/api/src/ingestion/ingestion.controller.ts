import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Controller, Headers, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { Queue } from 'bullmq';
import { createHash, timingSafeEqual } from 'node:crypto';
import {
  traccarWebhookSchema,
  type TraccarEvent,
  type TraccarPosition,
} from '@gps-tracking/shared-types';
import { DatabaseService } from '../database/database.service.js';
import { normalizeTraccarPosition } from './normalization.js';
import { RedisService } from './redis.service.js';
import type {
  DeviceTelemetryJob,
  TraccarDeviceContext,
} from './ingestion.types.js';
import { GPS_POSITION_QUEUE } from './ingestion.constants.js';

interface DeviceMappingRow {
  device_id: string;
  reseller_id: string;
  organization_id: string;
  traccar_device_id: number;
  imei: string;
  protocol: string;
  sim_status: TraccarDeviceContext['simStatus'];
}

function isPosition(item: TraccarPosition | TraccarEvent): item is TraccarPosition {
  return 'latitude' in item;
}

@Injectable()
@Controller('ingestion')
export class IngestionController {
  constructor(
    private readonly database: DatabaseService,
    private readonly redis: RedisService,
    @InjectQueue(GPS_POSITION_QUEUE)
    private readonly positionQueue: Queue<DeviceTelemetryJob>,
  ) {}

  @Post('traccar')
  async receiveTraccarWebhook(
    @Headers('authorization') authorization: string | undefined,
    @Req() request: Request,
  ) {
    this.assertAuthorized(authorization);

    const parsed = traccarWebhookSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Invalid Traccar webhook payload',
        issues: parsed.error.issues,
      });
    }

    const items = Array.isArray(parsed.data) ? parsed.data : [parsed.data];
    const positions = items.filter(isPosition).filter((position) => position.valid);
    const events = items.filter(
      (item): item is TraccarEvent => !isPosition(item),
    );
    const traccarDeviceIds = [...new Set(items.map((item) => item.deviceId))];
    const result = await this.database.query<DeviceMappingRow>(
      `SELECT device_id, reseller_id, organization_id, traccar_device_id,
              imei, protocol, sim_status
       FROM public.resolve_traccar_devices($1::integer[])`,
      [traccarDeviceIds],
    );
    const devices = new Map<number, TraccarDeviceContext>(
      result.rows.map((row) => [
        row.traccar_device_id,
        {
          deviceId: row.device_id,
          resellerId: row.reseller_id,
          organizationId: row.organization_id,
          traccarDeviceId: row.traccar_device_id,
          imei: row.imei,
          protocol: row.protocol,
          simStatus: row.sim_status,
        },
      ]),
    );

    const unknownDeviceIds = traccarDeviceIds.filter((id) => !devices.has(id));
    if (unknownDeviceIds.length > 0) {
      throw new BadRequestException(
        `Unknown or unassigned Traccar device IDs: ${unknownDeviceIds.join(', ')}`,
      );
    }

    const batches = new Map<string, DeviceTelemetryJob>();
    for (const position of positions) {
      const device = this.requireActiveDevice(devices, position.deviceId);
      const batch = this.getBatch(batches, device);
      batch.positions.push({
        traccarPositionId: position.id,
        position: normalizeTraccarPosition(position),
      });
    }
    for (const event of events) {
      const device = this.requireActiveDevice(devices, event.deviceId);
      this.getBatch(batches, device).events.push({ event });
    }

    const jobs = [...batches.values()].map((data) => {
      const sourceIds = [
        ...data.positions.map(({ traccarPositionId }) => `p${traccarPositionId}`),
        ...data.events.map(({ event }) => `e${event.id}`),
      ].sort();
      const jobId = createHash('sha256')
        .update(`${data.device.deviceId}:${sourceIds.join(',')}`)
        .digest('hex');
      return {
        name: 'process-device-telemetry',
        data,
        opts: { jobId },
      };
    });

    if (jobs.length > 0) {
      await this.positionQueue.addBulk(jobs);
    }

    for (const batch of batches.values()) {
      for (const entry of batch.positions) {
        const isLatest = await this.redis.cacheLatestPosition(
          batch.device.imei,
          entry.position,
        );
        if (isLatest) {
          await this.redis.publishOrganizationEvent(
            batch.device.organizationId,
            'position.received',
            {
              deviceId: batch.device.deviceId,
              resellerId: batch.device.resellerId,
              position: entry.position,
            },
          );
        }
      }
    }

    return {
      queuedBatches: jobs.length,
      acceptedPositions: positions.length,
      acceptedEvents: events.length,
    };
  }

  private assertAuthorized(authorization: string | undefined): void {
    const expectedToken = process.env.TRACCAR_FORWARD_TOKEN;
    if (!expectedToken || expectedToken.length < 32) {
      throw new Error('TRACCAR_FORWARD_TOKEN must contain at least 32 characters');
    }
    const providedToken = authorization?.match(/^Bearer (.+)$/i)?.[1];
    if (!providedToken) {
      throw new UnauthorizedException('Missing Traccar bearer token');
    }

    const expected = Buffer.from(expectedToken);
    const provided = Buffer.from(providedToken);
    if (
      expected.length !== provided.length ||
      !timingSafeEqual(expected, provided)
    ) {
      throw new UnauthorizedException('Invalid Traccar bearer token');
    }
  }

  private requireActiveDevice(
    devices: Map<number, TraccarDeviceContext>,
    traccarDeviceId: number,
  ): TraccarDeviceContext {
    const device = devices.get(traccarDeviceId);
    if (!device) {
      throw new BadRequestException(`Unknown Traccar device ID: ${traccarDeviceId}`);
    }
    if (device.simStatus !== 'ACTIVE') {
      throw new ForbiddenException('Device SIM is not active');
    }
    return device;
  }

  private getBatch(
    batches: Map<string, DeviceTelemetryJob>,
    device: TraccarDeviceContext,
  ): DeviceTelemetryJob {
    let batch = batches.get(device.deviceId);
    if (!batch) {
      batch = { device, positions: [], events: [] };
      batches.set(device.deviceId, batch);
    }
    return batch;
  }
}
