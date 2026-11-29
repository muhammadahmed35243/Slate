import express, { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler.js';
import * as billing from '../controllers/billing.controller.js';
import { verifyWebhookSecret } from '../integrations/vapi.js';
import { handleVapiEvent } from '../services/voice.service.js';

// Mounted at /api/webhooks BEFORE express.json(): signatures are checked against the
// exact raw bytes Stripe sent, so this router parses its own bodies.
const router = Router();

router.post('/stripe', express.raw({ type: 'application/json', limit: '1mb' }), asyncHandler(billing.webhook));

// Vapi end-of-call report → voice conversation (KAN-42). Shared secret in x-vapi-secret.
router.post(
  '/vapi',
  express.json({ limit: '2mb' }),
  asyncHandler(async (req, res) => {
    verifyWebhookSecret(req.get('x-vapi-secret'));
    res.json({ received: true, result: await handleVapiEvent(req.body) });
  }),
);

export default router;
