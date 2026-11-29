import { Router } from 'express';
import { requireRole } from '../middlewares/requireRole.js';
import { validate } from '../middlewares/validate.js';
import { checkLimit } from '../middlewares/planLimits.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { inviteSchema, changeRoleSchema, memberIdParams } from '../validators/team.validator.js';
import * as team from '../controllers/team.controller.js';

// Mounted at /businesses/:businessId/team AFTER auth + loadBusiness.
// Role matrix (D1 §4.3): Team — owner manages, manager views, staff has no access.
// Exception: any member may remove their OWN membership (leave), checked in the service.
const router = Router({ mergeParams: true });
const owner = requireRole('owner');
const byId = validate({ params: memberIdParams });

router.get('/', requireRole('owner', 'manager'), asyncHandler(team.list));
router.post('/invite', owner, validate({ body: inviteSchema }), checkLimit('seats'), asyncHandler(team.invite));
router.patch('/:memberId', owner, byId, validate({ body: changeRoleSchema }), asyncHandler(team.changeRole));
router.delete('/:memberId', byId, asyncHandler(team.remove));

export default router;
