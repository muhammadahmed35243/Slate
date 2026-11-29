import * as conversationService from '../services/conversation.service.js';

const bid = (req) => req.business.id;
const cid = (req) => req.valid.params.conversationId;

// GET /businesses/:businessId/conversations?channel&status&from&to&search&limit&offset
export const list = async (req, res) => {
  res.json(await conversationService.listConversations(bid(req), req.valid.query));
};

// GET /businesses/:businessId/conversations/:conversationId
export const get = async (req, res) => {
  res.json(await conversationService.getConversation(bid(req), cid(req)));
};

// PATCH /businesses/:businessId/conversations/:conversationId  { status?, notes? }
export const update = async (req, res) => {
  res.json(await conversationService.updateConversation(bid(req), cid(req), req.valid.body, req.user.id));
};

// DELETE /businesses/:businessId/conversations/:conversationId
export const remove = async (req, res) => {
  await conversationService.deleteConversation(bid(req), cid(req), req.user.id);
  res.status(204).end();
};

// POST /businesses/:businessId/conversations/:conversationId/messages  { content }  (staff reply)
export const reply = async (req, res) => {
  res.status(201).json(await conversationService.replyAsStaff(bid(req), cid(req), req.valid.body.content, req.user.id));
};
