import * as leadService from '../services/lead.service.js';

const bid = (req) => req.business.id;
const lid = (req) => req.valid.params.leadId;

// GET /businesses/:businessId/leads?status&search&limit
export const list = async (req, res) => {
  res.json(await leadService.listLeads(bid(req), req.valid.query));
};

// GET /businesses/:businessId/leads/:leadId
export const get = async (req, res) => {
  res.json(await leadService.getLead(bid(req), lid(req)));
};

// POST /businesses/:businessId/leads
export const create = async (req, res) => {
  res.status(201).json(await leadService.createLead(bid(req), req.valid.body, req.user.id));
};

// PATCH /businesses/:businessId/leads/:leadId
export const update = async (req, res) => {
  res.json(await leadService.updateLead(bid(req), lid(req), req.valid.body, req.user.id));
};

// DELETE /businesses/:businessId/leads/:leadId
export const remove = async (req, res) => {
  await leadService.deleteLead(bid(req), lid(req), req.user.id);
  res.status(204).end();
};
