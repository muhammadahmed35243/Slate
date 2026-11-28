import { getOverview } from '../services/overview.service.js';

// GET /api/businesses/:businessId/overview (any member: owner, manager, staff)
export const overview = async (req, res) => {
  res.json(await getOverview(req.business));
};
