import { timingSafeEqual } from 'node:crypto';
import { adminClient } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

// Public widget routes have no login. Two checks instead:
//   widgetAuth  : :widgetKey → req.widget (the business; archived = 404)
//   visitorAuth : X-Visitor-Token proves the visitor owns the conversation → req.conversation
// The admin client is used, always pinned to the resolved business id.

export const widgetAuth = asyncHandler(async (req, _res, next) => {
  const { data, error } = await adminClient
    .from('businesses')
    .select('id, name, archived_at')
    .eq('widget_key', req.params.widgetKey)
    .maybeSingle();
  if (error) throw error;
  if (!data || data.archived_at) throw AppError.notFound('Widget not found');
  req.widget = data;
  next();
});

const sameToken = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
};

// conversation id comes from :conversationId, or from body.conversation_id when
// optional (the slot picker can link a booking to a chat, but doesn't have to).
export const visitorAuth = ({ optional = false } = {}) =>
  asyncHandler(async (req, _res, next) => {
    const conversationId = req.valid?.params?.conversationId ?? req.valid?.body?.conversation_id;
    if (!conversationId) {
      if (optional) return next();
      throw AppError.badRequest('Missing conversation id');
    }
    const token = req.get('X-Visitor-Token');
    if (!token) throw AppError.unauthorized('Missing visitor token');

    const { data, error } = await adminClient
      .from('conversations')
      .select('id, business_id, assistant_id, status, visitor_token')
      .eq('id', conversationId)
      .eq('business_id', req.widget.id)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw AppError.notFound('Conversation not found');
    if (!sameToken(data.visitor_token, token)) throw AppError.forbidden('Invalid visitor token');

    const { visitor_token: _hidden, ...conversation } = data;
    req.conversation = conversation;
    next();
  });
