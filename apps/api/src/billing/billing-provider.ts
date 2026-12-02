export interface CreateCustomerInput {
  email: string;
  organizationName: string;
  resellerId: string;
}

export interface BillingProvider {
  createCustomer(input: CreateCustomerInput): Promise<{ customerId: string }>;
  createCheckoutSession(input: {
    customerId: string;
    successUrl: string;
    cancelUrl: string;
  }): Promise<{ checkoutUrl: string }>;
  verifyWebhook(payload: Buffer, signature: string): Promise<unknown>;
}
