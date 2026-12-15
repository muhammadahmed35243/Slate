import { adminClient } from '../config/supabase.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { getPlan, listPlans, planForPriceId, isPlan, downgradeBlockers, isUpgrade } from '../config/plans.js';
import * as stripeApi from '../integrations/stripe.js';
import { getUsage, countUsage } from './usage.service.js';
import { logActivity } from './activity.service.js';

// Billing (mockup 09). Stripe is the source of truth for paid subscriptions; the
// webhook keeps subscriptions in sync. Status values we store:
//   active | canceling (ends at period end) | past_due | unpaid | canceled
// Owner only (role matrix), enforced on the routes.

const SUB_FIELDS = 'plan_name, status, stripe_customer_id, stripe_subscription_id, renewed_at';
const hasLiveSub = (sub) => Boolean(sub.stripe_subscription_id) && sub.status !== 'canceled';

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

const publicPlan = ({ stripePriceId, ...p }) => ({ ...p, available: p.name === 'free' || Boolean(stripePriceId) });

async function getSub(businessId) {
  const sub = must(await adminClient.from('subscriptions').select(SUB_FIELDS).eq('business_id', businessId).maybeSingle());
  if (sub) return sub;
  // Businesses always get a free row on creation; create it if an old one is missing.
  return must(await adminClient.from('subscriptions').insert({ business_id: businessId }).select(SUB_FIELDS).single());
}

const updateSub = (businessId, changes) =>
  adminClient.from('subscriptions').update(changes).eq('business_id', businessId).select(SUB_FIELDS).single().then(must);

// GET /businesses/:bid/billing
export async function getBilling(businessId) {
  const sub = await getSub(businessId);
  const { usage, period_start: periodStart } = await getUsage(businessId);
  return {
    plan: publicPlan(getPlan(sub.plan_name)),
    status: sub.status,
    renewed_at: sub.renewed_at,
    has_subscription: hasLiveSub(sub),
    has_billing_account: Boolean(sub.stripe_customer_id),
    usage,
    period_start: periodStart,
    plans: listPlans().map(publicPlan),
    test_mode: stripeApi.isTestMode(),
  };
}

async function ensureCustomer(business, sub, email) {
  if (sub.stripe_customer_id) return sub.stripe_customer_id;
  const customer = await stripeApi.createCustomer({ businessId: business.id, name: business.name, email });
  await updateSub(business.id, { stripe_customer_id: customer.id });
  return customer.id;
}

const priceFor = (plan) => {
  const id = getPlan(plan).stripePriceId;
  if (!id) throw new AppError(`The ${plan} plan is not set up for payments yet`, 503, 'SERVICE_UNAVAILABLE');
  return id;
};

const billingUrl = (query = '') => `${env.CLIENT_URL}/dashboard/billing${query}`;

// POST /businesses/:bid/billing/checkout { plan } → { url } (first paid subscription)
export async function checkout(business, plan, user) {
  const sub = await getSub(business.id);
  if (hasLiveSub(sub)) throw new AppError('Already subscribed: change the plan instead', 409, 'ALREADY_SUBSCRIBED');
  const priceId = priceFor(plan);
  const customerId = await ensureCustomer(business, sub, user.email);
  const session = await stripeApi.createCheckoutSession({
    customerId,
    priceId,
    businessId: business.id,
    plan,
    successUrl: billingUrl('?checkout=success'),
    cancelUrl: billingUrl('?checkout=cancelled'),
  });
  return { url: session.url };
}

// POST /businesses/:bid/billing/change { plan } (existing subscription; downgrade rule)
export async function changePlan(business, plan, actorId) {
  const sub = await getSub(business.id);
  if (!hasLiveSub(sub)) throw new AppError('No active subscription: use checkout first', 409, 'NO_SUBSCRIPTION');
  if (sub.plan_name === plan && sub.status !== 'canceling') return getBilling(business.id);

  if (!isUpgrade(sub.plan_name, plan)) {
    const [assistants, seats] = await Promise.all([countUsage(business.id, 'assistants'), countUsage(business.id, 'seats')]);
    const blockers = downgradeBlockers(plan, { assistants, seats });
    if (blockers.length) {
      const what = blockers.map((b) => `${b.used} ${b.key} (the ${plan} plan allows ${b.limit})`).join(' and ');
      throw new AppError(`Remove some first: you have ${what}`, 409, 'DOWNGRADE_BLOCKED', { blockers });
    }
  }

  await stripeApi.changeSubscriptionPrice(sub.stripe_subscription_id, priceFor(plan));
  // Reflect it now; the customer.subscription.updated webhook confirms the same state.
  await updateSub(business.id, { plan_name: plan, status: 'active' });
  await logActivity(business.id, actorId, 'billing.plan_changed', `Plan changed from ${getPlan(sub.plan_name).label} to ${getPlan(plan).label}`);
  return getBilling(business.id);
}

// POST /businesses/:bid/billing/portal → { url } (card, invoices)
export async function portal(business) {
  const sub = await getSub(business.id);
  if (!sub.stripe_customer_id) throw new AppError('No billing account yet: subscribe to a plan first', 409, 'NO_BILLING_ACCOUNT');
  const session = await stripeApi.createPortalSession({ customerId: sub.stripe_customer_id, returnUrl: billingUrl() });
  return { url: session.url };
}

// POST /businesses/:bid/billing/sync: called when the owner returns from Stripe. Reads the
// subscription from Stripe itself, so a late or blocked webhook can't leave a paid plan inactive.
// The customer id comes from our own row, never from the request.
export async function syncFromStripe(businessId) {
  const sub = await getSub(businessId);
  const current = sub.stripe_customer_id && (await stripeApi.findSubscription(sub.stripe_customer_id));
  if (current) {
    await handleStripeEvent({
      type: 'customer.subscription.updated',
      data: { object: { ...current, metadata: { ...current.metadata, business_id: businessId } } },
    });
  }
  return getBilling(businessId);
}

// POST /businesses/:bid/billing/cancel → stays on the plan until the period ends
export async function cancel(business, actorId) {
  const sub = await getSub(business.id);
  if (!hasLiveSub(sub)) throw new AppError('There is no paid subscription to cancel', 409, 'NO_SUBSCRIPTION');
  if (sub.status === 'canceling') return getBilling(business.id);
  await stripeApi.cancelSubscription(sub.stripe_subscription_id);
  await updateSub(business.id, { status: 'canceling' });
  await logActivity(business.id, actorId, 'billing.canceling', `${getPlan(sub.plan_name).label} plan cancelled; it stays active until the period ends`);
  return getBilling(business.id);
}

// ───────────── Stripe webhook (POST /api/webhooks/stripe) ─────────────

async function businessIdFor({ metadata, customer, id }) {
  if (metadata?.business_id) return metadata.business_id;
  const bySub = id && must(await adminClient.from('subscriptions').select('business_id').eq('stripe_subscription_id', id).maybeSingle());
  if (bySub) return bySub.business_id;
  const byCustomer = customer && must(await adminClient.from('subscriptions').select('business_id').eq('stripe_customer_id', customer).maybeSingle());
  return byCustomer?.business_id ?? null;
}

const periodStart = (s) => s.current_period_start ?? s.items?.data?.[0]?.current_period_start;
const toIso = (unix) => (unix ? new Date(unix * 1000).toISOString() : new Date().toISOString());

const statusOf = (s) => (s.status === 'active' || s.status === 'trialing' ? (s.cancel_at_period_end ? 'canceling' : 'active') : s.status);

// Returns a short description of what happened (for logs and tests). Never throws for
// events we can't place: Stripe would just keep retrying them.
export async function handleStripeEvent(event) {
  const obj = event.data.object;
  switch (event.type) {
    case 'checkout.session.completed': {
      if (obj.mode !== 'subscription') return 'ignored: not a subscription';
      const bid = await businessIdFor(obj);
      const plan = isPlan(obj.metadata?.plan) ? obj.metadata.plan : null;
      if (!bid || !plan) return 'ignored: unknown business or plan';
      await updateSub(bid, {
        plan_name: plan,
        status: 'active',
        stripe_customer_id: obj.customer,
        stripe_subscription_id: obj.subscription,
        renewed_at: new Date().toISOString(),
      });
      await logActivity(bid, null, 'billing.subscribed', `Subscribed to the ${getPlan(plan).label} plan`);
      return `subscribed ${bid} to ${plan}`;
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated': {
      const bid = await businessIdFor(obj);
      const plan = planForPriceId(obj.items?.data?.[0]?.price?.id);
      if (!bid || !plan) return 'ignored: unknown business or price';
      if (['incomplete', 'incomplete_expired'].includes(obj.status)) return 'ignored: not paid yet';
      await updateSub(bid, {
        plan_name: plan,
        status: statusOf(obj),
        stripe_customer_id: obj.customer,
        stripe_subscription_id: obj.id,
        renewed_at: toIso(periodStart(obj)),
      });
      return `synced ${bid}: ${plan} ${statusOf(obj)}`;
    }
    case 'customer.subscription.deleted': {
      const bid = await businessIdFor(obj);
      if (!bid) return 'ignored: unknown business';
      await updateSub(bid, { plan_name: 'free', status: 'canceled', stripe_subscription_id: null });
      await logActivity(bid, null, 'billing.canceled', 'Paid plan ended: back on Free');
      return `canceled ${bid}`;
    }
    default:
      return `ignored: ${event.type}`;
  }
}
