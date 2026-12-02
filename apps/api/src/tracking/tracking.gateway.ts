import {
  Logger,
  OnModuleDestroy,
  UnauthorizedException,
} from '@nestjs/common';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { createAdapter } from '@socket.io/redis-adapter';
import { Redis } from 'ioredis';
import type { Namespace, Socket } from 'socket.io';
import { z } from 'zod';
import type { AuthenticatedUser } from '../common/auth.types.js';
import { verifyAccessToken } from '../common/jwt.js';
import { RedisService } from '../ingestion/redis.service.js';

const trackingEventSchema = z.object({
  event: z.enum(['position.received', 'position.updated', 'geofence.alert']),
  data: z.record(z.string(), z.unknown()),
  emittedAt: z.string().datetime({ offset: true }),
});

interface TrackingSocket extends Socket {
  data: {
    user?: AuthenticatedUser;
  };
}

@WebSocketGateway({
  namespace: '/tracking',
  cors: {
    origin: (origin, callback) => {
      const allowedOrigins =
        process.env.CORS_ORIGIN?.split(',').map((value) => value.trim()) ?? [
          'http://localhost:3001',
        ];
      callback(null, !origin || allowedOrigins.includes(origin));
    },
    credentials: true,
  },
})
export class TrackingGateway
  implements
    OnGatewayInit<Namespace>,
    OnGatewayConnection<TrackingSocket>,
    OnGatewayDisconnect<TrackingSocket>,
    OnModuleDestroy
{
  @WebSocketServer()
  private server!: Namespace;

  private readonly logger = new Logger(TrackingGateway.name);
  private publisher: Redis | null = null;
  private adapterSubscriber: Redis | null = null;
  private eventSubscriber: Redis | null = null;

  constructor(private readonly redis: RedisService) {}

  async afterInit(server: Namespace): Promise<void> {
    this.publisher = this.redis.createDuplicateClient();
    this.adapterSubscriber = this.redis.createDuplicateClient();
    this.eventSubscriber = this.redis.createDuplicateClient();

    await Promise.all([
      this.publisher.ping(),
      this.adapterSubscriber.ping(),
      this.eventSubscriber.ping(),
    ]);
    server.server.adapter(createAdapter(this.publisher, this.adapterSubscriber));

    this.eventSubscriber.on('pmessage', (_pattern, channel, message) => {
      this.forwardRedisEvent(channel, message);
    });
    await this.eventSubscriber.psubscribe('gps:tracking:org:*');
  }

  async handleConnection(client: TrackingSocket): Promise<void> {
    const bearer = client.handshake.headers.authorization;
    const token =
      typeof client.handshake.auth?.token === 'string'
        ? client.handshake.auth.token
        : typeof bearer === 'string' && bearer.startsWith('Bearer ')
          ? bearer.slice('Bearer '.length)
          : undefined;
    if (!token) {
      client.disconnect(true);
      return;
    }

    try {
      const user = verifyAccessToken(token);
      client.data.user = user;
      await client.join(`organization:${user.organizationId}`);
    } catch (error) {
      if (!(error instanceof UnauthorizedException)) {
        this.logger.error('Unable to authenticate tracking socket', error);
      }
      client.disconnect(true);
    }
  }

  handleDisconnect(client: TrackingSocket): void {
    delete client.data.user;
  }

  async onModuleDestroy(): Promise<void> {
    const clients = [
      this.publisher,
      this.adapterSubscriber,
      this.eventSubscriber,
    ].filter((client): client is Redis => client !== null);
    await Promise.all(clients.map((client) => client.quit()));
  }

  private forwardRedisEvent(channel: string, message: string): void {
    const match = /^gps:tracking:org:([0-9a-f-]{36})$/i.exec(channel);
    if (!match) {
      this.logger.warn('Ignoring tracking event on an invalid Redis channel');
      return;
    }

    let decoded: unknown;
    try {
      decoded = JSON.parse(message);
    } catch {
      this.logger.error('Ignoring malformed tracking event from Redis');
      return;
    }
    const parsed = trackingEventSchema.safeParse(decoded);
    if (!parsed.success) {
      this.logger.error('Ignoring invalid tracking event from Redis');
      return;
    }
    this.server
      .to(`organization:${match[1]}`)
      .emit(parsed.data.event, parsed.data.data);
  }
}
