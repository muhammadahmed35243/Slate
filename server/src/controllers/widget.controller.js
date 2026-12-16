import * as widget from '../services/widget.service.js';

// req.widget (the business) comes from widgetAuth; req.conversation from visitorAuth.

// GET /api/public/:widgetKey/config
export const config = async (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(await widget.getConfig(req.widget));
};

// POST /api/public/:widgetKey/conversations
export const start = async (req, res) => {
  res.status(201).json(await widget.startConversation(req.widget, req.valid.body));
};

// POST /api/public/:widgetKey/conversations/:conversationId/messages   (X-Visitor-Token)
export const send = async (req, res) => {
  res.json(await widget.sendMessage(req.conversation, req.valid.body.content));
};

// POST /api/public/:widgetKey/conversations/:conversationId/photos   (X-Visitor-Token, multipart: file, caption?)
export const sendPhoto = async (req, res) => {
  const { caption } = req.valid.body;
  res.status(201).json(await widget.sendMessage(req.conversation, caption || 'Sent a photo', req.file));
};

// GET /api/public/:widgetKey/conversations/:conversationId/messages?after=   (X-Visitor-Token)
export const list = async (req, res) => {
  res.json(await widget.listMessages(req.conversation, req.valid.query.after));
};

// GET /api/public/:widgetKey/slots?serviceId&date
export const slots = async (req, res) => {
  res.json(await widget.publicSlots(req.widget, req.valid.query));
};

// POST /api/public/:widgetKey/appointments   (X-Visitor-Token only when conversation_id is sent)
export const book = async (req, res) => {
  res.status(201).json(await widget.publicBook(req.widget, req.valid.body, req.conversation ?? null));
};
