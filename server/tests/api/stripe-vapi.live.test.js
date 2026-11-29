import { jest } from '@jest/globals';
import { env } from '../../src/config/env.js';
import { getPlan } from '../../src/config/plans.js';
import * as stripeApi from '../../src/integrations/stripe.js';
import * as vapi from '../../src/integrations/vapi.js';

// Live checks against the TEST Stripe account and the Vapi account.
// Each test cleans up what it creates. Skipped when the keys are missing.
jest.setTimeout(60000);

const stripeLive = env.STRIPE_SECRET_KEY ? describe : describe.skip;
stripeLive('Stripe (test mode)', () => {
  test('the key is a test key', () => {
    expect(stripeApi.isTestMode()).toBe(true);
  });

  test('customer + subscription checkout session for a plan price', async () => {
    const priceId = getPlan('starter').stripePriceId;
    if (!priceId) return; // run `npm run stripe:setup -w server -- --write` first
    const customer = await stripeApi.createCustomer({ businessId: 'test-business', name: 'Slate Test', email: 'billing-test@slate.test' });
    try {
      const session = await stripeApi.createCheckoutSession({
        customerId: customer.id,
        priceId,
        businessId: 'test-business',
        plan: 'starter',
        successUrl: 'http://localhost:3000/dashboard/billing?success=1',
        cancelUrl: 'http://localhost:3000/dashboard/billing',
      });
      expect(session.url).toMatch(/^https:\/\/checkout\.stripe\.com\//);
      expect(session).toMatchObject({ mode: 'subscription', client_reference_id: 'test-business', metadata: { business_id: 'test-business', plan: 'starter' } });
    } finally {
      await stripeApi.stripe().customers.del(customer.id);
    }
  });

  test('a bad request becomes a clean AppError, not a Stripe error', async () => {
    await expect(stripeApi.retrieveSubscription('sub_does_not_exist')).rejects.toMatchObject({ status: 400, code: 'BILLING_REJECTED' });
  });

  test('webhook signature: valid event accepted, tampered or missing rejected', () => {
    const payload = JSON.stringify({ id: 'evt_test', object: 'event', type: 'customer.subscription.updated', data: { object: {} } });
    const header = stripeApi.stripe().webhooks.generateTestHeaderString({ payload, secret: env.STRIPE_WEBHOOK_SECRET });
    expect(stripeApi.constructWebhookEvent(Buffer.from(payload), header).type).toBe('customer.subscription.updated');
    expect(() => stripeApi.constructWebhookEvent(Buffer.from(payload.replace('updated', 'deleted')), header)).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => stripeApi.constructWebhookEvent(Buffer.from(payload), undefined)).toThrow(expect.objectContaining({ status: 400 }));
  });
});

const vapiLive = env.VAPI_API_KEY ? describe : describe.skip;
vapiLive('Vapi', () => {
  test('create → read → update → delete an assistant (delete is idempotent)', async () => {
    const payload = vapi.buildVapiAssistant({
      business: { id: 'test-business', name: 'Slate Test Clinic' },
      assistant: { id: 'test-assistant', name: 'Vee' },
      systemPrompt: 'You are Vee, a test assistant.',
      greeting: 'Hello from the Slate test!',
      serverUrl: 'https://example.com/api',
    });
    const created = await vapi.createAssistant(payload);
    try {
      expect(created.id).toBeTruthy();
      expect(created.metadata).toEqual({ business_id: 'test-business', assistant_id: 'test-assistant' });
      expect(JSON.stringify(created)).not.toContain(env.VAPI_WEBHOOK_SECRET); // never echoed back

      const updated = await vapi.updateAssistant(created.id, { firstMessage: 'Updated greeting' });
      expect(updated.firstMessage).toBe('Updated greeting');
      expect((await vapi.getAssistant(created.id)).firstMessage).toBe('Updated greeting');
    } finally {
      await vapi.deleteAssistant(created.id);
    }
    await expect(vapi.getAssistant(created.id)).rejects.toMatchObject({ status: 404 });
    await expect(vapi.deleteAssistant(created.id)).resolves.toBeUndefined();
  });
});
