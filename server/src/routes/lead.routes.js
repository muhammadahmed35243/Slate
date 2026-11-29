import { Router } from 'express';
import { requireRole } from '../middlewares/requireRole.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { listLeadsQuery, createLeadSchema, updateLeadSchema, leadIdParams } from '../validators/lead.validator.js';
import * as lead from '../controllers/lead.controller.js';

// Mounted at /businesses/:businessId/leads AFTER auth + loadBusiness.
// Role matrix (D1 §4.3): every member can view, create and move leads; only owner/manager delete.
const router = Router({ mergeParams: true });
const byId = validate({ params: leadIdParams });

router.get('/', validate({ query: listLeadsQuery }), asyncHandler(lead.list));
router.post('/', validate({ body: createLeadSchema }), asyncHandler(lead.create));
router.get('/:leadId', byId, asyncHandler(lead.get));
router.patch('/:leadId', byId, validate({ body: updateLeadSchema }), asyncHandler(lead.update));
router.delete('/:leadId', requireRole('owner', 'manager'), byId, asyncHandler(lead.remove));

export default router;
