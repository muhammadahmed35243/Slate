import { Router } from 'express';
import { requireRole } from '../middlewares/requireRole.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { listConversationsQuery, conversationIdParams, updateConversationSchema, staffReplySchema } from '../validators/conversation.validator.js';
import * as conversation from '../controllers/conversation.controller.js';

// Mounted at /businesses/:businessId/conversations AFTER auth + loadBusiness.
// Role matrix (D1 §4.3): every member can view, reply and resolve; only owner/manager delete.
const router = Router({ mergeParams: true });
const byId = validate({ params: conversationIdParams });

router.get('/', validate({ query: listConversationsQuery }), asyncHandler(conversation.list));
router.get('/:conversationId', byId, asyncHandler(conversation.get));
router.patch('/:conversationId', byId, validate({ body: updateConversationSchema }), asyncHandler(conversation.update));
router.post('/:conversationId/messages', byId, validate({ body: staffReplySchema }), asyncHandler(conversation.reply));
router.delete('/:conversationId', requireRole('owner', 'manager'), byId, asyncHandler(conversation.remove));

export default router;
