import { adminClient } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import { loadAssistantContext, greetingFor } from './prompt.service.js';
import { runChat } from './chat.service.js';
import { widgetVoice } from './voice.service.js';
import { listSlots, getFreeSlots, bookAppointment } from './booking.service.js';
import { upsertConversationLead } from './lead.service.js';
import { localDate } from '../utils/slots.js';
import { uploadAttachment, withAttachmentUrls } from '../utils/storage.js';
import { logActivity } from './activity.service.js';

// Public widget API: no login. middlewares/widgetAuth.js resolves the business from the
// widget key (req.widget) and checks the visitor token (req.conversation) BEFORE these
// run; the monthly chat limit is middlewares/planLimits.js. Functions here receive
// those already-verified objects.
// The admin client is used, always filtered by the resolved business id.

const HISTORY_LIMIT = 20;
const FALLBACK_REPLY =
  "Sorry, I'm having trouble answering right now. Please leave your name and phone number and our team will get back to you shortly.";

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

// GET /public/:widgetKey/config: everything the widget needs to render.
export async function getConfig(widget) {
  const { id } = widget;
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
    voice: widgetVoice(ctx?.assistant), // Call button (KAN-42)
  };
}

// POST /public/:widgetKey/conversations
export async function startConversation(widget, visitor) {
  const businessId = widget.id;
  const { business, assistant } = await loadAssistantContext(businessId).catch((err) => {
    if (err.status === 404) throw new AppError('Chat is offline right now', 409, 'ASSISTANT_OFFLINE');
    throw err;
  });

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

const toOpenAiRole = (sender) => (sender === 'visitor' ? 'user' : 'assistant');

// The model only gets text. Tell it a photo was sent, so it doesn't guess what is in it.
const forModel = (m) =>
  m.attachment_path
    ? `[The customer sent a photo. You cannot see it, but the team can. Their caption: "${m.content}"]`
    : m.content;

// POST /public/:widgetKey/conversations/:conversationId/messages   text
// POST /public/:widgetKey/conversations/:conversationId/photos     photo + optional caption
export async function sendMessage(conversation, content, photo = null) {
  const businessId = conversation.business_id;
  const attachmentPath = photo && (await uploadAttachment({ businessId, conversationId: conversation.id }, photo));

  // Each query is a ~200 ms round trip and these three don't depend on each other, so they
  // run together to keep replies under 3 s (NFR-1).
  const [visitorMessage, recent, context] = await Promise.all([
    adminClient
      .from('messages')
      .insert({ conversation_id: conversation.id, business_id: businessId, sender: 'visitor', content, attachment_path: attachmentPath })
      .select('id, sender, content, attachment_path, created_at')
      .single()
      .then(must),
    adminClient
      .from('messages')
      .select('id, sender, content, attachment_path')
      .eq('conversation_id', conversation.id)
      .order('created_at', { ascending: false })
      .limit(HISTORY_LIMIT)
      .then(must),
    // Kept as a value: if this fails the visitor still gets the fallback reply below.
    loadAssistantContext(businessId, conversation.assistant_id ?? undefined).then((ctx) => ({ ctx }), (error) => ({ error })),
  ]);
  if (conversation.status === 'resolved') {
    await adminClient.from('conversations').update({ status: 'open' }).eq('id', conversation.id);
  }

  // Last N messages as context (oldest → newest), ending with the one just sent. The history
  // query ran alongside the insert, so it may or may not have seen that message.
  const history = [visitorMessage, ...recent.filter((m) => m.id !== visitorMessage.id)].slice(0, HISTORY_LIMIT).reverse();

  let replyText;
  let responseMs = null;
  try {
    if (context.error) throw context.error;
    // KAN-25: the assistant can capture leads, check free slots and book appointments.
    const { text, ms } = await runChat({
      ctx: context.ctx,
      conversationId: conversation.id,
      history: history.map((m) => ({ role: toOpenAiRole(m.sender), content: forModel(m) })),
    });
    replyText = text || FALLBACK_REPLY;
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

  return { messages: await withAttachmentUrls([visitorMessage, reply]) };
}

// GET /public/:widgetKey/conversations/:conversationId/messages?after=ISO
// The widget polls this to pick up staff replies sent from the dashboard.
export async function listMessages(conversation, after) {
  let q = adminClient
    .from('messages')
    .select('id, sender, content, attachment_path, created_at')
    .eq('conversation_id', conversation.id)
    .order('created_at')
    .limit(200);
  if (after) q = q.gt('created_at', after);
  return { status: conversation.status, messages: await withAttachmentUrls(must(await q)) };
}

// ───────────── Non-AI slot picker (KAN-33, NFR-6 fallback) ─────────────
// Visitors can only see and book services linked to the widget's active assistant
// (the same list GET /config shows), and only computed free slots (booking.service,
// visitor mode). The appointment always gets a lead, which becomes Won.

async function widgetContext(widget) {
  return loadAssistantContext(widget.id).catch((err) => {
    if (err.status === 404) throw new AppError('Booking is offline right now', 409, 'ASSISTANT_OFFLINE');
    throw err;
  });
}

function widgetService(assistant, serviceId) {
  const service = (assistant.services ?? []).find((s) => s.id === serviceId);
  if (!service) throw AppError.notFound('Service not found');
  return service;
}

// GET /public/:widgetKey/slots?serviceId&date
export async function publicSlots(widget, { serviceId, date }) {
  const { business, assistant } = await widgetContext(widget);
  return listSlots(business, widgetService(assistant, serviceId), date);
}

// POST /public/:widgetKey/appointments  { service_id, start, name, contact, conversation_id? }
// conversation: the visitor's chat (already token-checked) or null.
export async function publicBook(widget, body, conversation) {
  const { business, assistant } = await widgetContext(widget);
  const service = widgetService(assistant, body.service_id);
  const start = new Date(body.start);

  // Check the slot BEFORE creating a lead, so a refused booking leaves nothing behind.
  // bookAppointment checks again and the unique index catches a race; a visitor who
  // loses a race keeps a New lead with their details, so the team can follow up.
  const free = await getFreeSlots(business, service, localDate(start, business.timezone || 'UTC'));
  if (!free.some((s) => s.getTime() === start.getTime())) {
    throw new AppError('That time is not available. Please pick another.', 409, 'SLOT_UNAVAILABLE');
  }

  let leadId;
  if (conversation) {
    ({ lead: { id: leadId } } = await upsertConversationLead({
      businessId: business.id,
      conversationId: conversation.id,
      name: body.name,
      contact: body.contact,
      serviceId: service.id,
    }));
  } else {
    leadId = must(
      await adminClient
        .from('leads')
        .insert({ business_id: business.id, name: body.name, contact: body.contact, service_id: service.id })
        .select('id')
        .single(),
    ).id;
    await logActivity(business.id, null, 'lead.created', `New lead "${body.name}" from the booking widget`);
  }

  const appt = await bookAppointment({ business, service, start, leadId, mode: 'visitor', who: body.name });
  return {
    appointment_id: appt.id,
    scheduled_at: appt.scheduled_at,
    when: appt.when,
    service: { id: service.id, name: service.name, duration_minutes: service.duration_minutes },
  };
}
