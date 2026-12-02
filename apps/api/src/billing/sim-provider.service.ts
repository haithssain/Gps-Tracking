import { Injectable, ServiceUnavailableException } from '@nestjs/common';

export abstract class SimProviderService {
  abstract activateSim(iccid: string, eventId: string): Promise<void>;
  abstract suspendSim(iccid: string, eventId: string): Promise<void>;
}

@Injectable()
export class HttpSimProviderService extends SimProviderService {
  activateSim(iccid: string, eventId: string): Promise<void> {
    return this.updateSim(iccid, 'activate', eventId);
  }

  suspendSim(iccid: string, eventId: string): Promise<void> {
    return this.updateSim(iccid, 'suspend', eventId);
  }

  private async updateSim(
    iccid: string,
    action: 'activate' | 'suspend',
    eventId: string,
  ): Promise<void> {
    const endpoint = process.env.SIM_PROVIDER_API_URL;
    const apiKey = process.env.SIM_PROVIDER_API_KEY;
    if (!endpoint || !apiKey) {
      throw new ServiceUnavailableException('SIM provider integration is not configured');
    }

    const response = await fetch(
      `${endpoint.replace(/\/+$/, '')}/sims/${encodeURIComponent(iccid)}/${action}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `${action}-${eventId}-${iccid}`,
        },
        body: '{}',
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!response.ok) {
      throw new ServiceUnavailableException(
        `SIM provider rejected ${action} for ICCID ${iccid}`,
      );
    }
  }
}
