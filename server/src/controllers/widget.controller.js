import * as widget from '../services/widget.service.js';

const token = (req) => req.get('X-Visitor-Token');

// GET /api/public/:widgetKey/config
export const config = async (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(await widget.getConfig(req.valid.params.widgetKey));
};

// POST /api/public/:widgetKey/conversations
export const start = async (req, res) => {
  res.status(201).json(await widget.startConversation(req.valid.params.widgetKey, req.valid.body));
};

// POST /api/public/:widgetKey/conversations/:conversationId/messages   (X-Visitor-Token)
export const send = async (req, res) => {
  const { widgetKey, conversationId } = req.valid.params;
  res.json(await widget.sendMessage(widgetKey, conversationId, token(req), req.valid.body.content));
};

// GET /api/public/:widgetKey/conversations/:conversationId/messages?after=   (X-Visitor-Token)
export const list = async (req, res) => {
  const { widgetKey, conversationId } = req.valid.params;
  res.json(await widget.listMessages(widgetKey, conversationId, token(req), req.valid.query.after));
};

// GET /api/public/:widgetKey/slots?serviceId&date
export const slots = async (req, res) => {
  res.json(await widget.publicSlots(req.valid.params.widgetKey, req.valid.query));
};

// POST /api/public/:widgetKey/appointments   (X-Visitor-Token only when conversation_id is sent)
export const book = async (req, res) => {
  res.status(201).json(await widget.publicBook(req.valid.params.widgetKey, req.valid.body, token(req)));
};
