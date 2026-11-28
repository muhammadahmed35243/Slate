import { Router } from 'express';
import { requireRole } from '../middlewares/requireRole.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  createServiceSchema,
  bulkServiceSchema,
  updateServiceSchema,
  serviceIdParams,
} from '../validators/service.validator.js';
import * as service from '../controllers/service.controller.js';

// Mounted at /businesses/:businessId/services AFTER auth + loadBusiness.
// Read: any member. Write: owner or manager (role matrix, D1 §4.3).
const router = Router({ mergeParams: true });
const editors = requireRole('owner', 'manager');

router.get('/', asyncHandler(service.list));
router.post('/', editors, validate({ body: createServiceSchema }), asyncHandler(service.create));
router.post('/bulk', editors, validate({ body: bulkServiceSchema }), asyncHandler(service.createBulk));
router.get('/:serviceId', validate({ params: serviceIdParams }), asyncHandler(service.get));
router.patch(
  '/:serviceId',
  editors,
  validate({ params: serviceIdParams, body: updateServiceSchema }),
  asyncHandler(service.update),
);
router.delete('/:serviceId', editors, validate({ params: serviceIdParams }), asyncHandler(service.remove));

export default router;
