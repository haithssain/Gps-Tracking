import {
  ConflictException,
  Controller,
  Post,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../common/auth.guard.js';
import { CurrentUser } from '../common/current-user.decorator.js';
import type { AuthenticatedUser } from '../common/auth.types.js';
import { Roles } from '../common/roles.decorator.js';
import { RolesGuard } from '../common/roles.guard.js';
import { DatabaseService } from '../database/database.service.js';
import { StripeService } from './stripe.service.js';

interface ConnectSetup {
  stripe_connect_account_id: string | null;
  email: string;
}

interface CheckoutSetup {
  stripe_customer_id: string | null;
  billing_email: string;
  stripe_connect_account_id: string | null;
  commission_rate: string;
}

function appBaseUrl(): string {
  const value = process.env.APP_BASE_URL ?? 'http://localhost:3001';
  const parsed = new URL(value);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('APP_BASE_URL must use HTTP or HTTPS');
  }
  return parsed.origin;
}

@Controller('billing')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class BillingController {
  constructor(
    private readonly database: DatabaseService,
    private readonly stripe: StripeService,
  ) {}

  @Post('connect/onboarding')
  async connectOnboarding(@CurrentUser() user: AuthenticatedUser) {
    const setup = await this.database.withTenant(
      user.resellerId,
      async (client) => {
        const result = await client.query<ConnectSetup>(
          `SELECT r.stripe_connect_account_id, u.email
           FROM resellers r
           JOIN users u ON u.reseller_id = r.id
           WHERE r.id = $1 AND u.id = $2`,
          [user.resellerId, user.userId],
        );
        return result.rows[0];
      },
      user.organizationId,
    );
    if (!setup) {
      throw new ConflictException('Reseller billing account could not be found');
    }

    const stripe = this.stripe.getClient();
    let accountId = setup.stripe_connect_account_id;
    if (!accountId) {
      const country = process.env.STRIPE_DEFAULT_COUNTRY ?? 'US';
      if (!/^[A-Z]{2}$/.test(country)) {
        throw new Error('STRIPE_DEFAULT_COUNTRY must be a two-letter ISO country code');
      }
      const account = await stripe.accounts.create(
        {
          type: 'express',
          country,
          email: setup.email,
          capabilities: {
            card_payments: { requested: true },
            transfers: { requested: true },
          },
        },
        { idempotencyKey: `connect-account-${user.resellerId}` },
      );
      accountId = account.id;
      await this.database.withTenant(
        user.resellerId,
        async (client) => {
          await client.query(
            `UPDATE resellers
             SET stripe_connect_account_id = $1
             WHERE id = $2 AND stripe_connect_account_id IS NULL`,
            [accountId, user.resellerId],
          );
        },
        user.organizationId,
      );
    }

    const baseUrl = appBaseUrl();
    const link = await stripe.accountLinks.create({
      account: accountId,
      refresh_url: `${baseUrl}/settings/billing?connect=refresh`,
      return_url: `${baseUrl}/settings/billing?connect=complete`,
      type: 'account_onboarding',
    });
    return { url: link.url };
  }

  @Post('checkout')
  async createCheckout(@CurrentUser() user: AuthenticatedUser) {
    const setup = await this.database.withTenant(
      user.resellerId,
      async (client) => {
        const result = await client.query<CheckoutSetup>(
          `SELECT o.stripe_customer_id, o.billing_email,
                  r.stripe_connect_account_id, r.commission_rate
           FROM organizations o
           JOIN resellers r ON r.id = o.reseller_id
           WHERE o.id = $1 AND o.reseller_id = $2`,
          [user.organizationId, user.resellerId],
        );
        return result.rows[0];
      },
      user.organizationId,
    );
    if (!setup?.stripe_connect_account_id) {
      throw new ConflictException(
        'Complete Stripe Connect onboarding before creating a subscription',
      );
    }

    const priceId = process.env.STRIPE_SUBSCRIPTION_PRICE_ID;
    if (!priceId) {
      throw new ServiceUnavailableException('Stripe subscription price is not configured');
    }
    const commissionRate = Number(setup.commission_rate);
    if (
      !Number.isFinite(commissionRate) ||
      commissionRate < 0 ||
      commissionRate > 100
    ) {
      throw new Error('Reseller commission rate must be between 0 and 100 percent');
    }

    const stripe = this.stripe.getClient();
    let customerId = setup.stripe_customer_id;
    if (!customerId) {
      const customer = await stripe.customers.create(
        {
          email: setup.billing_email,
          metadata: {
            resellerId: user.resellerId,
            organizationId: user.organizationId,
          },
        },
        { idempotencyKey: `gps-customer-${user.organizationId}` },
      );
      customerId = customer.id;
      await this.database.withTenant(
        user.resellerId,
        async (client) => {
          await client.query(
            `UPDATE organizations
             SET stripe_customer_id = $1
             WHERE id = $2 AND reseller_id = $3
               AND stripe_customer_id IS NULL`,
            [customerId, user.organizationId, user.resellerId],
          );
        },
        user.organizationId,
      );
    }

    const baseUrl = appBaseUrl();
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer: customerId,
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${baseUrl}/dashboard?billing=success`,
      cancel_url: `${baseUrl}/settings/billing?billing=cancelled`,
      subscription_data: {
        application_fee_percent: commissionRate,
        transfer_data: { destination: setup.stripe_connect_account_id },
        metadata: {
          resellerId: user.resellerId,
          organizationId: user.organizationId,
        },
      },
    });
    if (!session.url) {
      throw new ServiceUnavailableException('Stripe did not return a checkout URL');
    }
    return { url: session.url };
  }
}
