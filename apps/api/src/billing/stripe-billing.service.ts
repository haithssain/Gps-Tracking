import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import type Stripe from 'stripe';
import { z } from 'zod';
import { DatabaseService } from '../database/database.service.js';
import { SimProviderService } from './sim-provider.service.js';

const customerReferenceSchema = z.union([
  z.string().min(1),
  z.object({ id: z.string().min(1) }).passthrough(),
]);
const invoiceSchema = z
  .object({ customer: customerReferenceSchema })
  .passthrough();
const subscriptionSchema = z
  .object({ customer: customerReferenceSchema })
  .passthrough();

interface TenantLookup {
  reseller_id: string;
  organization_id: string;
}

function customerId(reference: string | { id: string }): string {
  return typeof reference === 'string' ? reference : reference.id;
}

@Injectable()
export class StripeBillingService {
  constructor(
    private readonly database: DatabaseService,
    private readonly simProvider: SimProviderService,
  ) {}

  async handleWebhook(event: Stripe.Event): Promise<void> {
    switch (event.type) {
      case 'invoice.paid': {
        const parsed = invoiceSchema.safeParse(event.data.object);
        if (!parsed.success) {
          throw new BadRequestException('Stripe invoice event is missing its customer');
        }
        await this.applySubscriptionState(
          customerId(parsed.data.customer),
          'ACTIVE',
          'ACTIVE',
          event.id,
        );
        return;
      }
      case 'invoice.payment_failed': {
        const parsed = invoiceSchema.safeParse(event.data.object);
        if (!parsed.success) {
          throw new BadRequestException('Stripe invoice event is missing its customer');
        }
        await this.applySubscriptionState(
          customerId(parsed.data.customer),
          'PAST_DUE',
          'SUSPENDED',
          event.id,
        );
        return;
      }
      case 'customer.subscription.deleted': {
        const parsed = subscriptionSchema.safeParse(event.data.object);
        if (!parsed.success) {
          throw new BadRequestException(
            'Stripe subscription event is missing its customer',
          );
        }
        await this.applySubscriptionState(
          customerId(parsed.data.customer),
          'CANCELED',
          'SUSPENDED',
          event.id,
        );
      }
    }
  }

  private async applySubscriptionState(
    stripeCustomerId: string,
    subscriptionStatus: 'ACTIVE' | 'PAST_DUE' | 'CANCELED',
    simStatus: 'ACTIVE' | 'SUSPENDED',
    eventId: string,
  ): Promise<void> {
    const tenantResult = await this.database.query<TenantLookup>(
      `SELECT reseller_id, organization_id
       FROM public.resolve_stripe_customer($1)`,
      [stripeCustomerId],
    );
    const tenant = tenantResult.rows[0];
    if (!tenant) {
      throw new NotFoundException('Stripe customer is not associated with an organization');
    }

    const devices = await this.database.withTenant(
      tenant.reseller_id,
      async (client) => {
        const result = await client.query<{ iccid: string }>(
          `SELECT iccid FROM devices
           WHERE reseller_id = $1 AND organization_id = $2 AND iccid IS NOT NULL
           ORDER BY id`,
          [tenant.reseller_id, tenant.organization_id],
        );
        return result.rows;
      },
      tenant.organization_id,
    );

    for (const { iccid } of devices) {
      if (simStatus === 'ACTIVE') {
        await this.simProvider.activateSim(iccid, eventId);
      } else {
        await this.simProvider.suspendSim(iccid, eventId);
      }
    }

    await this.database.withTenant(
      tenant.reseller_id,
      async (client) => {
        await client.query(
          `UPDATE organizations
           SET subscription_status = $1
           WHERE id = $2 AND reseller_id = $3`,
          [subscriptionStatus, tenant.organization_id, tenant.reseller_id],
        );
        await client.query(
          `UPDATE devices
           SET sim_status = $1
           WHERE reseller_id = $2 AND organization_id = $3
             AND iccid IS NOT NULL`,
          [simStatus, tenant.reseller_id, tenant.organization_id],
        );
      },
      tenant.organization_id,
    );
  }
}
