import { Router } from 'express';
import { requireRole } from '../middlewares/requireRole.js';
import { validate } from '../middlewares/validate.js';
import { checkLimit } from '../middlewares/planLimits.js';
import { uploadImage } from '../middlewares/upload.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  createAssistantSchema,
  updateAssistantSchema,
  linksSchema,
  assistantIdParams,
  previewSchema,
} from '../validators/assistant.validator.js';
import * as assistant from '../controllers/assistant.controller.js';

// Mounted at /businesses/:businessId/assistants AFTER auth + loadBusiness.
// Read: any member. Write: owner or manager (role matrix, D1 §4.3).
const router = Router({ mergeParams: true });
const editors = requireRole('owner', 'manager');
const byId = validate({ params: assistantIdParams });

router.get('/', asyncHandler(assistant.list));
router.post('/', editors, validate({ body: createAssistantSchema }), checkLimit('assistants'), asyncHandler(assistant.create));
router.get('/:assistantId', byId, asyncHandler(assistant.get));
router.patch('/:assistantId', editors, byId, validate({ body: updateAssistantSchema }), asyncHandler(assistant.update));
router.delete('/:assistantId', editors, byId, asyncHandler(assistant.remove));
router.put('/:assistantId/links', editors, byId, validate({ body: linksSchema }), asyncHandler(assistant.setLinks));
router.post('/:assistantId/avatar', editors, byId, uploadImage, asyncHandler(assistant.setAvatar));
router.post('/:assistantId/preview', editors, byId, validate({ body: previewSchema }), asyncHandler(assistant.preview));
router.post('/:assistantId/voice', editors, byId, asyncHandler(assistant.syncVoice)); // Vapi sync (KAN-42)

export default router;
