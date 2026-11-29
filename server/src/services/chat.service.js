import { adminClient } from '../config/supabase.js';
import { chatCompletion } from '../integrations/openai.js';
import { buildSystemPrompt } from './prompt.service.js';
import { logActivity } from './activity.service.js';
import { computeSlots, zonedTimeToUtc, localDate, formatTime as localTime, formatDay as localDayLabel, isDateStr, dayWindow } from '../utils/slots.js';
import { pathTo } from '../utils/leadStateMachine.js';

// Widget chat engine: OpenAI with tool calling, so the assistant can
//   capture_lead         → save the visitor as a lead
//   get_available_slots  → read free times for a service on a day
//   book_appointment     → book one of those times
// Tools never throw at the model: they return { error, message } so it can recover
// and explain the problem to the visitor in plain words.
//
// Slot maths: utils/slots.js (KAN-28). Lead status rules: utils/leadStateMachine.js.
// TODO(KAN-31, KAN-32): the lead/booking writes move to lead.service and booking.service.

const MAX_TOOL_ROUNDS = 3;
const MAX_DAYS_AHEAD = 60;
const MAX_SLOTS_RETURNED = 12;

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

// ───────────── data access used by the tools ─────────────

function findService(assistant, wanted) {
  if (!wanted || typeof wanted !== 'string') return null;
  const services = assistant.services ?? [];
  const w = wanted.trim().toLowerCase();
  return (
    services.find((s) => s.id === wanted) ??
    services.find((s) => s.name.toLowerCase() === w) ??
    services.find((s) => s.name.toLowerCase().includes(w) || w.includes(s.name.toLowerCase())) ??
    null
  );
}

const serviceList = (assistant) => (assistant.services ?? []).map((s) => s.name);

async function freeSlots(business, service, date) {
  const tz = business.timezone || 'UTC';
  const { from, to } = dayWindow(date, tz);
  const rows = must(
    await adminClient
      .from('appointments')
      .select('scheduled_at, service:services(duration_minutes)')
      .eq('business_id', business.id)
      .eq('status', 'scheduled')
      .gte('scheduled_at', from.toISOString())
      .lt('scheduled_at', to.toISOString()),
  );
  return computeSlots({
    hours: business.hours,
    timeZone: tz,
    date,
    durationMinutes: service.duration_minutes ?? 30,
    booked: rows.map((r) => ({ start: new Date(r.scheduled_at), minutes: r.service?.duration_minutes ?? 30 })),
  });
}

function checkDate(date, business) {
  if (!isDateStr(date)) return { error: 'invalid_date', message: 'Use the date format YYYY-MM-DD.' };
  const tz = business.timezone || 'UTC';
  const today = localDate(new Date(), tz);
  if (date < today) return { error: 'date_in_past', message: `That date has passed. Today is ${today}.` };
  const limit = localDate(new Date(Date.now() + MAX_DAYS_AHEAD * 86_400_000), tz);
  if (date > limit) return { error: 'date_too_far', message: `Bookings open up to ${MAX_DAYS_AHEAD} days ahead.` };
  return null;
}

const cleanText = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// One lead per conversation (leads.conversation_id is unique): create it once, then keep it updated.
async function upsertLead({ business, conversationId, name, contact, serviceId }) {
  const existing = must(
    await adminClient
      .from('leads')
      .select('id, status')
      .eq('business_id', business.id)
      .eq('conversation_id', conversationId)
      .maybeSingle(),
  );
  const fields = { name, contact, ...(serviceId && { service_id: serviceId }) };

  await adminClient
    .from('conversations')
    .update({ visitor_name: name, visitor_contact: contact })
    .eq('id', conversationId)
    .eq('business_id', business.id);

  if (existing) {
    const lead = must(await adminClient.from('leads').update(fields).eq('id', existing.id).select('id, status').single());
    return { lead, created: false };
  }
  const lead = must(
    await adminClient
      .from('leads')
      .insert({ business_id: business.id, conversation_id: conversationId, ...fields })
      .select('id, status')
      .single(),
  );
  await logActivity(business.id, null, 'lead.created', `New lead "${name}" from chat`);
  return { lead, created: true };
}

// ───────────── the tools ─────────────

export const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'capture_lead',
      description:
        "Save the customer's name and phone number or email so the team can follow up. Call it as soon as the customer has shared both.",
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: "Customer's name" },
          contact: { type: 'string', description: 'Phone number or email' },
          service: { type: 'string', description: 'Service they are interested in, if any (name from the Services list)' },
        },
        required: ['name', 'contact'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_available_slots',
      description:
        "List free appointment start times for a service on one day, in the business's local time. Use the current date in your instructions to turn 'tomorrow' or 'Monday' into a date.",
      parameters: {
        type: 'object',
        properties: {
          service: { type: 'string', description: 'Service name from the Services list' },
          date: { type: 'string', description: 'Day to check, YYYY-MM-DD' },
        },
        required: ['service', 'date'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'book_appointment',
      description:
        'Book an appointment. Only call after the customer confirmed a time from get_available_slots and gave their name and contact. Pass that slot\'s exact "start" value.',
      parameters: {
        type: 'object',
        properties: {
          service: { type: 'string', description: 'Service name from the Services list' },
          start: { type: 'string', description: 'Exact "start" value of the chosen slot from get_available_slots' },
          name: { type: 'string', description: "Customer's name" },
          contact: { type: 'string', description: 'Phone number or email' },
        },
        required: ['service', 'start', 'name', 'contact'],
      },
    },
  },
];

const handlers = {
  async capture_lead(args, { business, assistant, conversationId }) {
    const name = cleanText(args.name, 120);
    const contact = cleanText(args.contact, 120);
    if (!name || contact.length < 5) return { error: 'missing_details', message: 'Ask for both a name and a phone number or email.' };
    const service = args.service ? findService(assistant, args.service) : null;
    const { created } = await upsertLead({ business, conversationId, name, contact, serviceId: service?.id });
    return { saved: true, updated: !created };
  },

  async get_available_slots(args, { business, assistant }) {
    const service = findService(assistant, args.service);
    if (!service) return { error: 'unknown_service', message: 'Ask which service they want.', services: serviceList(assistant) };
    const bad = checkDate(args.date, business);
    if (bad) return bad;

    const tz = business.timezone || 'UTC';
    const slots = await freeSlots(business, service, args.date);
    return {
      service: service.name,
      duration_minutes: service.duration_minutes ?? 30,
      date: args.date,
      day: localDayLabel(zonedTimeToUtc(args.date, '12:00', tz), tz),
      slots: slots.slice(0, MAX_SLOTS_RETURNED).map((s) => ({ start: s.toISOString(), time: localTime(s, tz) })),
      ...(slots.length > MAX_SLOTS_RETURNED && { more_available: slots.length - MAX_SLOTS_RETURNED }),
      ...(!slots.length && { message: 'No free times that day (closed or fully booked). Suggest another day.' }),
    };
  },

  async book_appointment(args, { business, assistant, conversationId }) {
    const service = findService(assistant, args.service);
    if (!service) return { error: 'unknown_service', message: 'Ask which service they want.', services: serviceList(assistant) };
    const name = cleanText(args.name, 120);
    const contact = cleanText(args.contact, 120);
    if (!name || contact.length < 5) return { error: 'missing_details', message: 'Ask for both a name and a phone number or email.' };

    const start = new Date(args.start);
    if (Number.isNaN(start.getTime())) return { error: 'invalid_start', message: 'Call get_available_slots and use a "start" value from it.' };
    const tz = business.timezone || 'UTC';
    const date = localDate(start, tz);
    const bad = checkDate(date, business);
    if (bad) return bad;

    const free = await freeSlots(business, service, date);
    if (!free.some((s) => s.getTime() === start.getTime())) {
      return { error: 'slot_unavailable', message: 'That time is not free. Offer other times from get_available_slots.' };
    }

    const { lead } = await upsertLead({ business, conversationId, name, contact, serviceId: service.id });
    const { data: appt, error } = await adminClient
      .from('appointments')
      .insert({ business_id: business.id, lead_id: lead.id, service_id: service.id, scheduled_at: start.toISOString() })
      .select('id, scheduled_at')
      .single();
    if (error?.code === '23505') {
      // NFR-6: someone else took the slot a moment ago; the unique index stopped the double booking.
      return { error: 'slot_taken', message: 'That time was just booked by someone else. Offer other times.' };
    }
    if (error) throw error;

    // Booking in the chat = contacted by the assistant + appointment booked → Won (D2 Fig. 14).
    // A lead that is already final (e.g. Lost) keeps its status; the appointment still counts.
    if (pathTo(lead.status, 'won')?.length) {
      await adminClient.from('leads').update({ status: 'won', status_changed_at: new Date().toISOString() }).eq('id', lead.id);
    }
    const when = `${localDayLabel(start, tz)} at ${localTime(start, tz)}`;
    await logActivity(business.id, null, 'appointment.booked', `${name} booked ${service.name} for ${when}`);

    return { booked: true, appointment_id: appt.id, service: service.name, when };
  },
};

export async function executeTool(name, args, ctx) {
  const handler = handlers[name];
  if (!handler) return { error: 'unknown_tool' };
  try {
    return await handler(args ?? {}, ctx);
  } catch (err) {
    console.error(`chat tool ${name} failed:`, err.message);
    return { error: 'internal_error', message: 'Something went wrong. Offer to have the team follow up instead.' };
  }
}

// Runs one visitor turn: model → tools → model … until it answers in text.
// history: [{ role: 'user'|'assistant', content }] (oldest → newest)
// Returns { text, ms, toolsUsed }. Errors from OpenAI propagate; the caller stores a fallback.
export async function runChat({ ctx, history, conversationId }) {
  const messages = [{ role: 'system', content: buildSystemPrompt(ctx) }, ...history];
  const toolCtx = { business: ctx.business, assistant: ctx.assistant, conversationId };
  const toolsUsed = [];
  let ms = 0;

  for (let round = 0; ; round += 1) {
    const lastRound = round >= MAX_TOOL_ROUNDS;
    const res = await chatCompletion({ messages, tools: TOOLS, toolChoice: lastRound ? 'none' : 'auto' });
    ms += res.ms;
    const calls = res.message.tool_calls ?? [];
    if (!calls.length || lastRound) return { text: res.message.content?.trim() ?? '', ms, toolsUsed };

    messages.push({ role: 'assistant', content: res.message.content ?? null, tool_calls: calls });
    for (const call of calls) {
      let args = {};
      try {
        args = JSON.parse(call.function?.arguments || '{}');
      } catch {
        /* malformed arguments → handler reports what's missing */
      }
      const result = await executeTool(call.function?.name, args, toolCtx);
      toolsUsed.push(call.function?.name);
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
    }
  }
}
