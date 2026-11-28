import { timingSafeEqual } from 'node:crypto';
import { adminClient } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import { chatCompletion } from '../integrations/openai.js';
import { loadAssistantContext, buildSystemPrompt, greetingFor } from './prompt.service.js';
import { logActivity } from './activity.service.js';

// Public widget API: no login. A business is identified by its widget_key, and a
// visitor proves they own a conversation with the visitor_token returned when it started.
// The admin client is used, always filtered by the resolved business id.

// Conversations per calendar month (Billing mockup). Soban's planLimits (KAN-40)
// will centralise this; until then the rule lives here.
const MONTHLY_CONVERSATIONS = { free: 50, starter: 150, growth: 500, pro: Infinity };
const HISTORY_LIMIT = 20;
const FALLBACK_REPLY =
  "Sorry, I'm having trouble answering right now. Please leave your name and phone number and our team will get back to you shortly.";

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

export async function resolveWidget(widgetKey) {
  const business = must(
    await adminClient
      .from('businesses')
      .select('id, name, archived_at')
      .eq('widget_key', widgetKey)
      .maybeSingle(),
  );
  if (!business || business.archived_at) throw AppError.notFound('Widget not found');
  return business;
}

// GET /public/:widgetKey/config: everything the widget needs to render.
export async function getConfig(widgetKey) {
  const { id } = await resolveWidget(widgetKey);
  let ctx;
  try {
    ctx = await loadAssistantContext(id);
  } catch (err) {
    if (err.status !== 404) throw err;
    ctx = null; // no active assistant: widget shows "offline"
  }
  const business =
    ctx?.business ??
    must(await adminClient.from('businesses').select('name, category, address, phone, hours, timezone, lat, lng, logo_url').eq('id', id).single());

  return {
    business: {
      name: business.name,
      category: business.category,
      logo_url: business.logo_url,
      address: business.address,
      phone: business.phone,
      hours: business.hours,
      timezone: business.timezone,
      has_map: business.lat != null && business.lng != null,
    },
    assistant: ctx
      ? { name: ctx.assistant.name, avatar_url: ctx.assistant.avatar_url, greeting: greetingFor(ctx.assistant, business) }
      : null,
    services: (ctx?.assistant.services ?? []).map(({ id: sid, name, price, duration_minutes }) => ({
      id: sid,
      name,
      price,
      duration_minutes,
    })),
    online: Boolean(ctx),
  };
}

async function checkMonthlyLimit(businessId) {
  const sub = must(await adminClient.from('subscriptions').select('plan_name').eq('business_id', businessId).maybeSingle());
  const plan = sub?.plan_name ?? 'free';
  const limit = MONTHLY_CONVERSATIONS[plan] ?? 50;
  if (limit === Infinity) return;

  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const { count, error } = await adminClient
    .from('conversations')
    .select('id', { count: 'exact', head: true })
    .eq('business_id', businessId)
    .gte('started_at', monthStart.toISOString());
  if (error) throw error;
  if (count >= limit) {
    // The visitor sees a polite message. The owner sees usage on the Billing page.
    throw new AppError('This chat is temporarily unavailable. Please call the business directly.', 403, 'PLAN_LIMIT', {
      limit,
      used: count,
      plan,
    });
  }
}

// POST /public/:widgetKey/conversations
export async function startConversation(widgetKey, visitor) {
  const { id: businessId } = await resolveWidget(widgetKey);
  const { business, assistant } = await loadAssistantContext(businessId).catch((err) => {
    if (err.status === 404) throw new AppError('Chat is offline right now', 409, 'ASSISTANT_OFFLINE');
    throw err;
  });
  await checkMonthlyLimit(businessId);

  const conversation = must(
    await adminClient
      .from('conversations')
      .insert({
        business_id: businessId,
        assistant_id: assistant.id,
        channel: 'chat',
        visitor_name: visitor.visitor_name ?? null,
        visitor_contact: visitor.visitor_contact ?? null,
      })
      .select('id, visitor_token, started_at')
      .single(),
  );

  const greeting = must(
    await adminClient
      .from('messages')
      .insert({ conversation_id: conversation.id, business_id: businessId, sender: 'assistant', content: greetingFor(assistant, business) })
      .select('id, sender, content, created_at')
      .single(),
  );

  await logActivity(businessId, null, 'conversation.started', `New chat${visitor.visitor_name ? ` from ${visitor.visitor_name}` : ''}`);

  return { conversation_id: conversation.id, visitor_token: conversation.visitor_token, messages: [greeting] };
}

const sameToken = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
};

// Loads the conversation only if it belongs to this widget's business AND the token matches.
async function authorizeVisitor(widgetKey, conversationId, token) {
  if (!token) throw AppError.unauthorized('Missing visitor token');
  const { id: businessId } = await resolveWidget(widgetKey);
  const conversation = must(
    await adminClient
      .from('conversations')
      .select('id, business_id, assistant_id, status, visitor_token')
      .eq('id', conversationId)
      .eq('business_id', businessId)
      .maybeSingle(),
  );
  if (!conversation) throw AppError.notFound('Conversation not found');
  if (!sameToken(conversation.visitor_token, token)) throw AppError.forbidden('Invalid visitor token');
  return conversation;
}

const toOpenAiRole = (sender) => (sender === 'visitor' ? 'user' : 'assistant');

// POST /public/:widgetKey/conversations/:conversationId/messages
export async function sendMessage(widgetKey, conversationId, token, content) {
  const conversation = await authorizeVisitor(widgetKey, conversationId, token);
  const businessId = conversation.business_id;

  const visitorMessage = must(
    await adminClient
      .from('messages')
      .insert({ conversation_id: conversation.id, business_id: businessId, sender: 'visitor', content })
      .select('id, sender, content, created_at')
      .single(),
  );
  if (conversation.status === 'resolved') {
    await adminClient.from('conversations').update({ status: 'open' }).eq('id', conversation.id);
  }

  // Last N messages as context (oldest → newest), including the one just sent.
  const recent = must(
    await adminClient
      .from('messages')
      .select('sender, content')
      .eq('conversation_id', conversation.id)
      .order('created_at', { ascending: false })
      .limit(HISTORY_LIMIT),
  ).reverse();

  let replyText;
  let responseMs = null;
  try {
    const ctx = await loadAssistantContext(businessId, conversation.assistant_id ?? undefined);
    const { message, ms } = await chatCompletion({
      messages: [
        { role: 'system', content: buildSystemPrompt(ctx) },
        ...recent.map((m) => ({ role: toOpenAiRole(m.sender), content: m.content })),
      ],
    });
    replyText = message.content?.trim() || FALLBACK_REPLY;
    responseMs = ms;
  } catch (err) {
    // NFR-6: never leave the visitor hanging. Store a safe fallback instead of failing.
    console.error('widget reply failed:', err.message);
    replyText = FALLBACK_REPLY;
  }

  const reply = must(
    await adminClient
      .from('messages')
      .insert({ conversation_id: conversation.id, business_id: businessId, sender: 'assistant', content: replyText, response_ms: responseMs })
      .select('id, sender, content, created_at')
      .single(),
  );

  return { messages: [visitorMessage, reply] };
}

// GET /public/:widgetKey/conversations/:conversationId/messages?after=ISO
// The widget polls this to pick up staff replies sent from the dashboard.
export async function listMessages(widgetKey, conversationId, token, after) {
  const conversation = await authorizeVisitor(widgetKey, conversationId, token);
  let q = adminClient
    .from('messages')
    .select('id, sender, content, created_at')
    .eq('conversation_id', conversation.id)
    .order('created_at')
    .limit(200);
  if (after) q = q.gt('created_at', after);
  return { status: conversation.status, messages: must(await q) };
}
