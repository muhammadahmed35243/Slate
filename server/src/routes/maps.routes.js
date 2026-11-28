import { Router } from 'express';
import { auth } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { autocompleteQuery, placeParams, placeQuery } from '../validators/maps.validator.js';
import * as maps from '../controllers/maps.controller.js';

const router = Router();

// Logged-in users only (onboarding wizard + settings), to protect the Maps quota.
router.use(auth);

router.get('/autocomplete', validate({ query: autocompleteQuery }), asyncHandler(maps.autocomplete));
router.get('/place/:placeId', validate({ params: placeParams, query: placeQuery }), asyncHandler(maps.place));

export default router;
