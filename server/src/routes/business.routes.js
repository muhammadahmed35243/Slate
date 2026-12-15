import { Router } from 'express';
import { auth } from '../middlewares/auth.js';
import { loadBusiness } from '../middlewares/loadBusiness.js';
import { requireRole } from '../middlewares/requireRole.js';
import { validate } from '../middlewares/validate.js';
import { uploadImage } from '../middlewares/upload.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  createBusinessSchema,
  updateBusinessSchema,
  businessIdParams,
  importSchema,
} from '../validators/business.validator.js';
import * as business from '../controllers/business.controller.js';
import * as overview from '../controllers/overview.controller.js';
import faqRoutes from './faq.routes.js';
import serviceRoutes from './service.routes.js';
import assistantRoutes from './assistant.routes.js';
import conversationRoutes from './conversation.routes.js';
import leadRoutes from './lead.routes.js';
import appointmentRoutes from './appointment.routes.js';
import teamRoutes from './team.routes.js';
import billingRoutes from './billing.routes.js';

const router = Router();

router.use(auth);

router.post('/', validate({ body: createBusinessSchema }), asyncHandler(business.create));
router.get('/', asyncHandler(business.list));
router.post('/import', validate({ body: importSchema }), asyncHandler(business.importPreview));

// Everything under /:businessId: valid id → active member → role check
const member = [validate({ params: businessIdParams }), loadBusiness];

router.get('/:businessId', member, asyncHandler(business.get));
router.patch(
  '/:businessId',
  member,
  requireRole('owner'),
  validate({ body: updateBusinessSchema }),
  asyncHandler(business.update),
);
router.delete('/:businessId', member, requireRole('owner'), asyncHandler(business.remove));

// Logo (owner): multipart, field "file"
router.post('/:businessId/logo', member, requireRole('owner'), uploadImage, asyncHandler(business.setLogo));
router.delete('/:businessId/logo', member, requireRole('owner'), asyncHandler(business.removeLogo));

// Overview dashboard (all roles)
router.get('/:businessId/overview', member, asyncHandler(overview.overview));

// Module routers nested under a business (each uses Router({ mergeParams: true }))
router.use('/:businessId/faqs', member, faqRoutes);
router.use('/:businessId/services', member, serviceRoutes);
router.use('/:businessId/assistants', member, assistantRoutes);
router.use('/:businessId/conversations', member, conversationRoutes);
router.use('/:businessId/leads', member, leadRoutes);
router.use('/:businessId/appointments', member, appointmentRoutes);
router.use('/:businessId/team', member, teamRoutes);
router.use('/:businessId/billing', member, billingRoutes);

export default router;
