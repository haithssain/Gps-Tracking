import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import Stripe from 'stripe';

@Injectable()
export class StripeService {
  private client: Stripe | null = null;

  getClient(): Stripe {
    if (this.client) {
      return this.client;
    }
    const secretKey = process.env.STRIPE_SECRET_KEY;
    if (!secretKey) {
      throw new ServiceUnavailableException('Stripe billing is not configured');
    }
    this.client = new Stripe(secretKey);
    return this.client;
  }
}
