import * as assistantService from '../services/assistant.service.js';

const bid = (req) => req.business.id;
const aid = (req) => req.valid.params.assistantId;

// GET /businesses/:businessId/assistants
export const list = async (req, res) => {
  res.json(await assistantService.listAssistants(bid(req)));
};

// GET /businesses/:businessId/assistants/:assistantId (with linked FAQs + services)
export const get = async (req, res) => {
  res.json(await assistantService.getAssistant(bid(req), aid(req)));
};

// POST /businesses/:businessId/assistants (plan limit applies)
export const create = async (req, res) => {
  res.status(201).json(await assistantService.createAssistant(bid(req), req.valid.body, req.user.id));
};

// PATCH /businesses/:businessId/assistants/:assistantId
export const update = async (req, res) => {
  res.json(await assistantService.updateAssistant(bid(req), aid(req), req.valid.body));
};

// DELETE /businesses/:businessId/assistants/:assistantId
export const remove = async (req, res) => {
  await assistantService.deleteAssistant(bid(req), aid(req), req.user.id);
  res.status(204).end();
};

// PUT /businesses/:businessId/assistants/:assistantId/links  { faqIds?, serviceIds? }
export const setLinks = async (req, res) => {
  res.json(await assistantService.setLinks(bid(req), aid(req), req.valid.body));
};

// POST /businesses/:businessId/assistants/:assistantId/avatar  (multipart, field "file")
export const setAvatar = async (req, res) => {
  res.json(await assistantService.setAvatar(bid(req), aid(req), req.file));
};

// POST /businesses/:businessId/assistants/:assistantId/preview  { message, history?, draft? }
export const preview = async (req, res) => {
  res.json(await assistantService.previewAssistant(bid(req), aid(req), req.valid.body));
};
