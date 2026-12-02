import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { BillingController } from './billing.controller.js';
import { SimProviderService, HttpSimProviderService } from './sim-provider.service.js';
import { StripeBillingService } from './stripe-billing.service.js';
import { StripeService } from './stripe.service.js';
import { StripeWebhookController } from './stripe-webhook.controller.js';

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [BillingController, StripeWebhookController],
  providers: [
    StripeService,
    StripeBillingService,
    { provide: SimProviderService, useClass: HttpSimProviderService },
  ],
})
export class BillingModule {}
