import { Router } from 'express';
import { requireRole } from '../middlewares/requireRole.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { paidPlanSchema } from '../validators/billing.validator.js';
import * as billing from '../controllers/billing.controller.js';

// Mounted at /businesses/:businessId/billing AFTER auth + loadBusiness.
// Role matrix (D1 §4.3): Billing is owner only.
const router = Router({ mergeParams: true });
router.use(requireRole('owner'));

router.get('/', asyncHandler(billing.get));
router.post('/checkout', validate({ body: paidPlanSchema }), asyncHandler(billing.checkout));
router.post('/change', validate({ body: paidPlanSchema }), asyncHandler(billing.change));
router.post('/portal', asyncHandler(billing.portal));
router.post('/sync', asyncHandler(billing.sync));
router.post('/cancel', asyncHandler(billing.cancel));

export default router;
