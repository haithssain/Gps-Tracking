import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import type { NormalizedPosition } from '@gps-tracking/shared-types';

const latestPositionScript = `
local current = redis.call('GET', KEYS[1])
if current then
  local ok, decoded = pcall(cjson.decode, current)
  if ok and tonumber(decoded.timeMs or 0) >= tonumber(ARGV[1]) then
    return 0
  end
end
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
return 1
`;

const releaseLockScript = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly client: Redis;

  constructor() {
    const redisUrl = process.env.REDIS_URL;
    if (!redisUrl) {
      throw new Error('REDIS_URL is required');
    }
    this.client = new Redis(redisUrl, { maxRetriesPerRequest: null });
  }

  async cacheLatestPosition(
    imei: string,
    position: NormalizedPosition,
  ): Promise<boolean> {
    const timeMs = Date.parse(position.time);
    const value = JSON.stringify({ ...position, timeMs });
    const result = await this.client.eval(
      latestPositionScript,
      1,
      `device:last_pos:${imei}`,
      String(timeMs),
      value,
      '86400',
    );
    return Number(result) === 1;
  }

  getValue(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async setValue(key: string, value: string, ttlSeconds: number): Promise<void> {
    const result = await this.client.set(key, value, 'EX', ttlSeconds);
    if (result !== 'OK') {
      throw new Error(`Redis did not cache key ${key}`);
    }
  }

  async deleteValue(key: string): Promise<void> {
    await this.client.del(key);
  }

  async publishOrganizationEvent(
    organizationId: string,
    event: string,
    data: Record<string, unknown>,
  ): Promise<void> {
    await this.client.publish(
      `gps:tracking:org:${organizationId}`,
      JSON.stringify({ event, data, emittedAt: new Date().toISOString() }),
    );
  }

  createDuplicateClient(): Redis {
    return this.client.duplicate();
  }

  async withDeviceLock<T>(
    deviceId: string,
    operation: () => Promise<T>,
  ): Promise<T> {
    const key = `gps:ingestion:lock:${deviceId}`;
    const token = randomUUID();
    const acquired = await this.client.set(key, token, 'PX', 120_000, 'NX');
    if (acquired !== 'OK') {
      throw new Error(`Could not acquire ingestion lock for device ${deviceId}`);
    }

    try {
      return await operation();
    } finally {
      await this.client.eval(releaseLockScript, 1, key, token);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.quit();
  }
}
