import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/AppError.js';
import { assertWithinLimit } from '../services/usage.service.js';
import { LIMIT_KEYS } from '../config/plans.js';

// Usage: router.post('/', checkLimit('assistants'), handler)
// Works after loadBusiness (dashboard routes) or widgetAuth (public widget routes).
// Over the limit → 403 PLAN_LIMIT with details { limit, used, plan, resource }.
export function checkLimit(key) {
  if (!LIMIT_KEYS.includes(key)) throw new Error(`checkLimit: unknown limit "${key}"`);
  return asyncHandler(async (req, _res, next) => {
    const businessId = req.business?.id ?? req.widget?.id;
    if (!businessId) throw AppError.forbidden('No business context');
    await assertWithinLimit(businessId, key);
    next();
  });
}
