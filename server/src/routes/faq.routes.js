import { Router } from 'express';
import { requireRole } from '../middlewares/requireRole.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  createFaqSchema,
  bulkFaqSchema,
  updateFaqSchema,
  listFaqQuery,
  faqIdParams,
} from '../validators/faq.validator.js';
import * as faq from '../controllers/faq.controller.js';

// Mounted at /businesses/:businessId/faqs AFTER auth + loadBusiness.
// Read: any member. Write: owner or manager (role matrix, D1 §4.3).
const router = Router({ mergeParams: true });
const editors = requireRole('owner', 'manager');

router.get('/', validate({ query: listFaqQuery }), asyncHandler(faq.list));
router.post('/', editors, validate({ body: createFaqSchema }), asyncHandler(faq.create));
router.post('/bulk', editors, validate({ body: bulkFaqSchema }), asyncHandler(faq.createBulk));
router.get('/:faqId', validate({ params: faqIdParams }), asyncHandler(faq.get));
router.patch('/:faqId', editors, validate({ params: faqIdParams, body: updateFaqSchema }), asyncHandler(faq.update));
router.delete('/:faqId', editors, validate({ params: faqIdParams }), asyncHandler(faq.remove));

export default router;
