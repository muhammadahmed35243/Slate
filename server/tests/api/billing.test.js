import { jest } from '@jest/globals';
import request from 'supertest';
import app from '../../src/app.js';
import { adminClient } from '../../src/config/supabase.js';
import { env } from '../../src/config/env.js';
import { getPlan } from '../../src/config/plans.js';
import { stripe } from '../../src/integrations/stripe.js';
import { createTestUser, deleteTestUser } from '../helpers/users.js';

// Real Stripe TEST mode: test card pm_card_visa, everything created is deleted in afterAll.
// Webhooks are simulated by signing events with STRIPE_WEBHOOK_SECRET, as Stripe would.
const ready = env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET && getPlan('starter').stripePriceId;
const suite = ready ? describe : describe.skip;
jest.setTimeout(120000);

let owner, manager, bid, customerId, subscriptionId;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });
const url = (path = '') => `/api/businesses/${bid}/billing${path}`;
const sub = async () => (await adminClient.from('subscriptions').select('*').eq('business_id', bid).single()).data;

function sendWebhook(type, object, { secret = env.STRIPE_WEBHOOK_SECRET, signature } = {}) {
  const payload = JSON.stringify({ id: `evt_test_${Date.now()}`, object: 'event', type, data: { object } });
  const header = signature ?? stripe().webhooks.generateTestHeaderString({ payload, secret });
  const req = request(app).post('/api/webhooks/stripe').set('Content-Type', 'application/json');
  if (header) req.set('stripe-signature', header);
  return req.send(payload);
}

suite('Billing (Stripe test mode)', () => {
  beforeAll(async () => {
    [owner, manager] = await Promise.all([createTestUser('bl-owner'), createTestUser('bl-manager')]);
    bid = (await request(app).post('/api/businesses').set(as(owner)).send({ name: 'Billing Clinic' })).body.id;
    await adminClient.from('business_members').insert({ business_id: bid, user_id: manager.user.id, invited_email: manager.user.email, role: 'manager', status: 'active' });
  });

  afterAll(async () => {
    if (customerId) await stripe().customers.del(customerId).catch(() => {}); // also ends its subscriptions
    await Promise.all([owner, manager].map((u) => deleteTestUser(u?.user)));
  });

  test('owner sees plan, usage and the plan list; billing is owner only', async () => {
    const res = await request(app).get(url()).set(as(owner));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      plan: { name: 'free', priceMonthly: 0 },
      status: 'active',
      has_subscription: false,
      has_billing_account: false,
      test_mode: true,
      usage: { conversations: { used: 0, limit: 50 }, assistants: { used: 0, limit: 1 }, seats: { used: 2, limit: 2 } }, // owner + manager
    });
    expect(res.body.plans.map((p) => [p.name, p.priceMonthly, p.available])).toEqual([
      ['free', 0, true],
      ['starter', 19, true],
      ['growth', 49, true],
      ['pro', 99, true],
    ]);
    expect(JSON.stringify(res.body)).not.toMatch(/price_|cus_|sub_/); // no Stripe ids leak
    expect((await request(app).get(url()).set(as(manager))).status).toBe(403);
  });

  test('nothing to change, cancel or manage before subscribing', async () => {
    expect((await request(app).post(url('/change')).set(as(owner)).send({ plan: 'pro' })).body.error.code).toBe('NO_SUBSCRIPTION');
    expect((await request(app).post(url('/cancel')).set(as(owner))).body.error.code).toBe('NO_SUBSCRIPTION');
    expect((await request(app).post(url('/portal')).set(as(owner))).body.error.code).toBe('NO_BILLING_ACCOUNT');
    expect((await request(app).post(url('/sync')).set(as(owner))).body.plan.name).toBe('free'); // no customer: nothing to sync
    expect((await request(app).post(url('/checkout')).set(as(owner)).send({ plan: 'free' })).status).toBe(400);
  });

  test('checkout creates the Stripe customer once and returns a Checkout URL', async () => {
    const res = await request(app).post(url('/checkout')).set(as(owner)).send({ plan: 'starter' });
    expect(res.status).toBe(200);
    expect(res.body.url).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    customerId = (await sub()).stripe_customer_id;
    expect(customerId).toMatch(/^cus_/);

    await request(app).post(url('/checkout')).set(as(owner)).send({ plan: 'growth' });
    expect((await sub()).stripe_customer_id).toBe(customerId); // reused, not a second customer
  });

  test('paying (test card) + checkout.session.completed webhook → Starter active', async () => {
    const pm = await stripe().paymentMethods.attach('pm_card_visa', { customer: customerId });
    await stripe().customers.update(customerId, { invoice_settings: { default_payment_method: pm.id } });
    const s = await stripe().subscriptions.create({
      customer: customerId,
      items: [{ price: getPlan('starter').stripePriceId }],
      metadata: { business_id: bid, plan: 'starter' },
    });
    subscriptionId = s.id;
    expect(s.status).toBe('active');

    // The webhook never arrived: returning from Checkout still activates the plan.
    expect((await request(app).post(url('/sync')).set(as(manager))).status).toBe(403);
    const synced = await request(app).post(url('/sync')).set(as(owner));
    expect(synced.status).toBe(200);
    expect(synced.body).toMatchObject({ plan: { name: 'starter' }, status: 'active', has_subscription: true });
    expect(await sub()).toMatchObject({ plan_name: 'starter', stripe_subscription_id: subscriptionId });

    const res = await sendWebhook('checkout.session.completed', {
      object: 'checkout.session',
      mode: 'subscription',
      customer: customerId,
      subscription: subscriptionId,
      metadata: { business_id: bid, plan: 'starter' },
    });
    expect(res.status).toBe(200);
    expect(await sub()).toMatchObject({ plan_name: 'starter', status: 'active', stripe_subscription_id: subscriptionId });

    const sync = await sendWebhook('customer.subscription.updated', await stripe().subscriptions.retrieve(subscriptionId));
    expect(sync.body.result).toMatch(/synced .* starter active/);
    expect((await sub()).renewed_at).toBeTruthy();

    const billing = (await request(app).get(url()).set(as(owner))).body;
    expect(billing).toMatchObject({ plan: { name: 'starter' }, has_subscription: true, usage: { conversations: { limit: 150 } } });
    expect((await request(app).post(url('/checkout')).set(as(owner)).send({ plan: 'pro' })).body.error.code).toBe('ALREADY_SUBSCRIBED');
  });

  test('upgrade to Pro changes the Stripe price; downgrade is blocked while over the limit', async () => {
    const up = await request(app).post(url('/change')).set(as(owner)).send({ plan: 'pro' });
    expect(up.status).toBe(200);
    expect(up.body.plan.name).toBe('pro');
    const live = await stripe().subscriptions.retrieve(subscriptionId);
    expect(live.items.data[0].price.id).toBe(getPlan('pro').stripePriceId);

    const ids = [];
    for (const name of ['Ann', 'Bob', 'Cat']) {
      const r = await request(app).post(`/api/businesses/${bid}/assistants`).set(as(owner)).send({ name });
      expect(r.status).toBe(201); // Pro allows 3
      ids.push(r.body.id);
    }
    const down = await request(app).post(url('/change')).set(as(owner)).send({ plan: 'growth' });
    expect(down.status).toBe(409);
    expect(down.body.error).toMatchObject({ code: 'DOWNGRADE_BLOCKED', details: { blockers: [{ key: 'assistants', used: 3, limit: 1 }] } });

    for (const id of ids.slice(1)) await request(app).delete(`/api/businesses/${bid}/assistants/${id}`).set(as(owner));
    expect((await request(app).post(url('/change')).set(as(owner)).send({ plan: 'growth' })).body.plan.name).toBe('growth');
  });

  test('portal returns a Stripe-hosted URL', async () => {
    const res = await request(app).post(url('/portal')).set(as(owner));
    expect(res.status).toBe(200);
    expect(res.body.url).toMatch(/^https:\/\/billing\.stripe\.com\//);
  });

  test('cancel keeps the plan until the period ends, then the deleted webhook drops to Free', async () => {
    const res = await request(app).post(url('/cancel')).set(as(owner));
    expect(res.body).toMatchObject({ status: 'canceling', plan: { name: 'growth' } });
    const live = await stripe().subscriptions.retrieve(subscriptionId);
    expect(live.cancel_at_period_end).toBe(true);

    await sendWebhook('customer.subscription.updated', live); // Stripe echoes the change
    expect((await sub()).status).toBe('canceling');

    const ended = await stripe().subscriptions.cancel(subscriptionId);
    await sendWebhook('customer.subscription.deleted', ended);
    expect(await sub()).toMatchObject({ plan_name: 'free', status: 'canceled', stripe_subscription_id: null });

    const types = (await adminClient.from('activity_log').select('type').eq('business_id', bid).order('created_at')).data.map((a) => a.type);
    expect(types.filter((t) => t.startsWith('billing.'))).toEqual(['billing.subscribed', 'billing.plan_changed', 'billing.plan_changed', 'billing.canceling', 'billing.canceled']);
  });

  test('webhook security: unsigned, wrongly signed or tampered events are rejected', async () => {
    const obj = { object: 'subscription', id: 'sub_fake', customer: customerId, metadata: { business_id: bid } };
    expect((await sendWebhook('customer.subscription.deleted', obj, { signature: '' })).status).toBe(400);
    expect((await sendWebhook('customer.subscription.deleted', obj, { secret: 'whsec_wrong' })).status).toBe(400);
    expect((await sendWebhook('customer.subscription.deleted', obj, { signature: 't=1,v1=deadbeef' })).status).toBe(400);
  });

  test('events we cannot place are acknowledged (so Stripe stops retrying) and change nothing', async () => {
    const before = await sub();
    const other = await sendWebhook('customer.subscription.deleted', { object: 'subscription', id: 'sub_unknown', customer: 'cus_unknown' });
    expect(other.body).toEqual({ received: true, result: 'ignored: unknown business' });
    expect((await sendWebhook('invoice.paid', { object: 'invoice' })).body.result).toBe('ignored: invoice.paid');
    expect(await sub()).toEqual(before);
  });
});
