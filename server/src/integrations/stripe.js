import Stripe from 'stripe';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

// Stripe, called ONLY from the server (test mode outside production, enforced in env.js).
// Every function turns Stripe errors into clean AppErrors so callers never leak them.

let client;
export function stripe() {
  if (!env.STRIPE_SECRET_KEY) throw new AppError('Billing is not configured', 503, 'SERVICE_UNAVAILABLE');
  client ??= new Stripe(env.STRIPE_SECRET_KEY, { maxNetworkRetries: 2, timeout: 15000, appInfo: { name: 'Slate' } });
  return client;
}

export const isTestMode = () => Boolean(env.STRIPE_SECRET_KEY?.startsWith('sk_test_'));

async function call(label, fn) {
  try {
    return await fn(stripe());
  } catch (err) {
    if (err instanceof AppError) throw err;
    console.error(`Stripe ${label} failed:`, err.type ?? err.name, err.message);
    if (err.type === 'StripeInvalidRequestError') throw new AppError('Billing request was rejected', 400, 'BILLING_REJECTED');
    if (err.type === 'StripeRateLimitError') throw new AppError('Billing is busy, please try again', 503, 'SERVICE_UNAVAILABLE');
    throw new AppError('Billing is unavailable right now', 502, 'UPSTREAM_ERROR');
  }
}

// One Stripe customer per business (subscriptions.stripe_customer_id).
export const createCustomer = ({ businessId, name, email }) =>
  call('createCustomer', (s) => s.customers.create({ name, email, metadata: { business_id: businessId } }));

// Checkout for a subscription. business_id travels in metadata so the webhook knows who paid.
export const createCheckoutSession = ({ customerId, priceId, businessId, plan, successUrl, cancelUrl }) =>
  call('createCheckoutSession', (s) =>
    s.checkout.sessions.create({
      mode: 'subscription',
      customer: customerId,
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: successUrl,
      cancel_url: cancelUrl,
      client_reference_id: businessId,
      metadata: { business_id: businessId, plan },
      subscription_data: { metadata: { business_id: businessId, plan } },
      allow_promotion_codes: false,
    }),
  );

// Stripe-hosted page to update the card, see invoices, cancel.
export const createPortalSession = ({ customerId, returnUrl }) =>
  call('createPortalSession', (s) => s.billingPortal.sessions.create({ customer: customerId, return_url: returnUrl }));

// The customer's current subscription (ended ones are left out), or null.
export const findSubscription = (customerId) =>
  call('findSubscription', async (s) => (await s.subscriptions.list({ customer: customerId, limit: 1 })).data[0] ?? null);

export const retrieveSubscription = (subscriptionId) =>
  call('retrieveSubscription', (s) => s.subscriptions.retrieve(subscriptionId));

// Cancel at the end of the paid period (default) or immediately.
export const cancelSubscription = (subscriptionId, { immediately = false } = {}) =>
  call('cancelSubscription', (s) =>
    immediately ? s.subscriptions.cancel(subscriptionId) : s.subscriptions.update(subscriptionId, { cancel_at_period_end: true }),
  );

// Webhook: verifies the Stripe-Signature header against the RAW request body.
// Throws 400 for a bad or missing signature (never trust an unsigned event).
export function constructWebhookEvent(rawBody, signature) {
  if (!env.STRIPE_WEBHOOK_SECRET) throw new AppError('Billing webhook is not configured', 503, 'SERVICE_UNAVAILABLE');
  if (!signature) throw AppError.badRequest('Missing Stripe signature');
  try {
    return stripe().webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);
  } catch {
    throw AppError.badRequest('Invalid Stripe signature');
  }
}

// Switch an existing subscription to another price (prorated). Stripe sends
// customer.subscription.updated afterwards, which the webhook syncs.
export const changeSubscriptionPrice = (subscriptionId, priceId) =>
  call('changeSubscriptionPrice', async (s) => {
    const sub = await s.subscriptions.retrieve(subscriptionId);
    return s.subscriptions.update(subscriptionId, {
      items: [{ id: sub.items.data[0].id, price: priceId }],
      proration_behavior: 'create_prorations',
      cancel_at_period_end: false,
    });
  });
