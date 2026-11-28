import * as serviceService from '../services/service.service.js';

const bid = (req) => req.business.id;

// GET /businesses/:businessId/services
export const list = async (req, res) => {
  res.json(await serviceService.listServices(bid(req)));
};

// GET /businesses/:businessId/services/:serviceId
export const get = async (req, res) => {
  res.json(await serviceService.getService(bid(req), req.valid.params.serviceId));
};

// POST /businesses/:businessId/services
export const create = async (req, res) => {
  const [service] = await serviceService.createServices(bid(req), [req.valid.body], req.user.id);
  res.status(201).json(service);
};

// POST /businesses/:businessId/services/bulk  { items: [...] } (e.g. from website import)
export const createBulk = async (req, res) => {
  res.status(201).json(await serviceService.createServices(bid(req), req.valid.body.items, req.user.id));
};

// PATCH /businesses/:businessId/services/:serviceId
export const update = async (req, res) => {
  res.json(await serviceService.updateService(bid(req), req.valid.params.serviceId, req.valid.body));
};

// DELETE /businesses/:businessId/services/:serviceId
export const remove = async (req, res) => {
  await serviceService.deleteService(bid(req), req.valid.params.serviceId);
  res.status(204).end();
};
