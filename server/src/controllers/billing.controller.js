import * as billing from '../services/billing.service.js';
import { constructWebhookEvent } from '../integrations/stripe.js';

// GET /businesses/:businessId/billing
export const get = async (req, res) => {
  res.json(await billing.getBilling(req.business.id));
};

// POST /businesses/:businessId/billing/checkout  { plan }
export const checkout = async (req, res) => {
  res.json(await billing.checkout(req.business, req.valid.body.plan, req.user));
};

// POST /businesses/:businessId/billing/change  { plan }
export const change = async (req, res) => {
  res.json(await billing.changePlan(req.business, req.valid.body.plan, req.user.id));
};

// POST /businesses/:businessId/billing/portal
export const portal = async (req, res) => {
  res.json(await billing.portal(req.business));
};

// POST /businesses/:businessId/billing/sync
export const sync = async (req, res) => {
  res.json(await billing.syncFromStripe(req.business.id));
};

// POST /businesses/:businessId/billing/cancel
export const cancel = async (req, res) => {
  res.json(await billing.cancel(req.business, req.user.id));
};

// POST /api/webhooks/stripe  (raw body; signature checked before anything else)
export const webhook = async (req, res) => {
  const event = constructWebhookEvent(req.body, req.get('stripe-signature'));
  const result = await billing.handleStripeEvent(event);
  res.json({ received: true, result });
};
