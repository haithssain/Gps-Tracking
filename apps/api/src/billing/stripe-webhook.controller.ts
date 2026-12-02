import {
  BadRequestException,
  Controller,
  Headers,
  Post,
  RawBodyRequest,
  Req,
} from '@nestjs/common';
import type Stripe from 'stripe';
import type { Request } from 'express';
import { StripeService } from './stripe.service.js';
import { StripeBillingService } from './stripe-billing.service.js';

@Controller('webhooks')
export class StripeWebhookController {
  constructor(
    private readonly stripe: StripeService,
    private readonly billing: StripeBillingService,
  ) {}

  @Post('stripe')
  async handleStripeWebhook(
    @Req() request: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature: string | undefined,
  ) {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) {
      throw new Error('STRIPE_WEBHOOK_SECRET is required');
    }
    if (!signature || !request.rawBody) {
      throw new BadRequestException('Stripe signature and raw request body are required');
    }

    const stripe = this.stripe.getClient();
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(request.rawBody, signature, secret);
    } catch {
      throw new BadRequestException('Invalid Stripe webhook signature or payload');
    }
    await this.billing.handleWebhook(event);
    return { received: true };
  }
}
