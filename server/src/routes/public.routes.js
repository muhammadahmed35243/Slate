import { Router } from 'express';
import { validate } from '../middlewares/validate.js';
import { publicReadLimit, startConversationLimit, sendMessageLimit, publicBookingLimit } from '../middlewares/rateLimit.js';
import { widgetAuth, visitorAuth } from '../middlewares/widgetAuth.js';
import { uploadImage } from '../middlewares/upload.js';
import { checkLimit } from '../middlewares/planLimits.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { widgetMapParams, widgetMapQuery } from '../validators/maps.validator.js';
import {
  widgetKeyParams,
  conversationParams,
  startConversationSchema,
  sendMessageSchema,
  photoCaptionSchema,
  pollQuery,
  publicSlotsQuery,
  publicBookingSchema,
} from '../validators/widget.validator.js';
import * as maps from '../controllers/maps.controller.js';
import * as widget from '../controllers/widget.controller.js';

// Public widget API: no login.
// Order on every route: rate limit → validate → widgetAuth (:widgetKey → business)
// → [plan limit] → [visitorAuth: X-Visitor-Token → conversation] → handler.
const router = Router();

router.get('/:widgetKey/config', publicReadLimit, validate({ params: widgetKeyParams }), widgetAuth, asyncHandler(widget.config));
router.get('/:widgetKey/map', publicReadLimit, validate({ params: widgetMapParams, query: widgetMapQuery }), asyncHandler(maps.widgetMap));

router.post(
  '/:widgetKey/conversations',
  startConversationLimit,
  validate({ params: widgetKeyParams, body: startConversationSchema }),
  widgetAuth,
  checkLimit('conversations'), // monthly chats per plan
  asyncHandler(widget.start),
);
router.post(
  '/:widgetKey/conversations/:conversationId/messages',
  sendMessageLimit,
  validate({ params: conversationParams, body: sendMessageSchema }),
  widgetAuth,
  visitorAuth(),
  asyncHandler(widget.send),
);
// The visitor token is checked BEFORE the upload is read into memory.
router.post(
  '/:widgetKey/conversations/:conversationId/photos',
  sendMessageLimit,
  validate({ params: conversationParams }),
  widgetAuth,
  visitorAuth(),
  uploadImage,
  validate({ body: photoCaptionSchema }),
  asyncHandler(widget.sendPhoto),
);
router.get(
  '/:widgetKey/conversations/:conversationId/messages',
  publicReadLimit,
  validate({ params: conversationParams, query: pollQuery }),
  widgetAuth,
  visitorAuth(),
  asyncHandler(widget.list),
);

// Slot picker + booking (KAN-33): the non-AI fallback for booking (NFR-6).
router.get(
  '/:widgetKey/slots',
  publicReadLimit,
  validate({ params: widgetKeyParams, query: publicSlotsQuery }),
  widgetAuth,
  asyncHandler(widget.slots),
);
router.post(
  '/:widgetKey/appointments',
  publicBookingLimit,
  validate({ params: widgetKeyParams, body: publicBookingSchema }),
  widgetAuth,
  visitorAuth({ optional: true }), // only when conversation_id is sent
  asyncHandler(widget.book),
);

export default router;
