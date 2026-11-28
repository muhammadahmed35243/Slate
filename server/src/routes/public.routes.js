import { Router } from 'express';
import { validate } from '../middlewares/validate.js';
import { publicReadLimit, startConversationLimit, sendMessageLimit } from '../middlewares/rateLimit.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { widgetMapParams, widgetMapQuery } from '../validators/maps.validator.js';
import {
  widgetKeyParams,
  conversationParams,
  startConversationSchema,
  sendMessageSchema,
  pollQuery,
} from '../validators/widget.validator.js';
import * as maps from '../controllers/maps.controller.js';
import * as widget from '../controllers/widget.controller.js';

// Public widget API: no login, identified by :widgetKey.
// Visitors prove a conversation is theirs with the X-Visitor-Token header.
// (Slots and appointment booking get added here by Sajjad, KAN-33.)
const router = Router();

router.get('/:widgetKey/config', publicReadLimit, validate({ params: widgetKeyParams }), asyncHandler(widget.config));
router.get('/:widgetKey/map', publicReadLimit, validate({ params: widgetMapParams, query: widgetMapQuery }), asyncHandler(maps.widgetMap));

router.post(
  '/:widgetKey/conversations',
  startConversationLimit,
  validate({ params: widgetKeyParams, body: startConversationSchema }),
  asyncHandler(widget.start),
);
router.post(
  '/:widgetKey/conversations/:conversationId/messages',
  sendMessageLimit,
  validate({ params: conversationParams, body: sendMessageSchema }),
  asyncHandler(widget.send),
);
router.get(
  '/:widgetKey/conversations/:conversationId/messages',
  publicReadLimit,
  validate({ params: conversationParams, query: pollQuery }),
  asyncHandler(widget.list),
);

export default router;
