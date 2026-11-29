import express, { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler.js';
import * as billing from '../controllers/billing.controller.js';

// Mounted at /api/webhooks BEFORE express.json(): signatures are checked against the
// exact raw bytes Stripe sent, so this router parses its own bodies.
const router = Router();

router.post('/stripe', express.raw({ type: 'application/json', limit: '1mb' }), asyncHandler(billing.webhook));

export default router;
