import { Router } from 'express';
import { validate } from '../middlewares/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { widgetMapParams, widgetMapQuery } from '../validators/maps.validator.js';
import * as maps from '../controllers/maps.controller.js';

// Public widget API: no login, identified by :widgetKey.
// (Widget config, conversations, messages, slots and appointments get added here by their owners.)
const router = Router();

router.get('/:widgetKey/map', validate({ params: widgetMapParams, query: widgetMapQuery }), asyncHandler(maps.widgetMap));

export default router;
