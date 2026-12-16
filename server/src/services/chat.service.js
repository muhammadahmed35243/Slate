import { chatCompletion } from '../integrations/openai.js';
import { buildSystemPrompt } from './prompt.service.js';
import { zonedTimeToUtc, localDate, formatTime as localTime, formatDay as localDayLabel } from '../utils/slots.js';
import { getFreeSlots, assertBookableDate, bookAppointment } from './booking.service.js';
import { upsertConversationLead } from './lead.service.js';

// Widget chat engine: OpenAI with tool calling, so the assistant can
//   capture_lead         → save the visitor as a lead
//   get_available_slots  → read free times for a service on a day
//   book_appointment     → book one of those times
// Tools never throw at the model: they return { error, message } so it can recover
// and explain the problem to the visitor in plain words.
//
// Slot maths: utils/slots.js (KAN-28). Lead status rules: utils/leadStateMachine.js.
// Leads: lead.service (KAN-31). Slots and booking rules: booking.service (KAN-32),
// the same engine the staff Appointments API and the public slot picker use.

const MAX_TOOL_ROUNDS = 3;
const MAX_SLOTS_RETURNED = 12;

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

// booking.service throws AppError with codes like DATE_IN_PAST; the model gets them as
// { error: 'date_in_past', message } so it can explain the problem to the visitor.
const toToolError = (err) => {
  if (!err?.code || !err.status || err.status >= 500) throw err;
  return { error: err.code.toLowerCase(), message: err.message };
};

function checkDate(date, business) {
  try {
    assertBookableDate(date, business);
    return null;
  } catch (err) {
    return toToolError(err);
  }
}

const cleanText = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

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
    const { created } = await upsertConversationLead({ businessId: business.id, conversationId, name, contact, serviceId: service?.id });
    return { saved: true, updated: !created };
  },

  async get_available_slots(args, { business, assistant }) {
    const service = findService(assistant, args.service);
    if (!service) return { error: 'unknown_service', message: 'Ask which service they want.', services: serviceList(assistant) };
    const bad = checkDate(args.date, business);
    if (bad) return bad;

    const tz = business.timezone || 'UTC';
    const slots = await getFreeSlots(business, service, args.date);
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

    // Re-check before saving anything, so a refused slot doesn't create or change a lead.
    const bad = checkDate(localDate(start, business.timezone || 'UTC'), business);
    if (bad) return bad;
    const free = await getFreeSlots(business, service, localDate(start, business.timezone || 'UTC'));
    if (!free.some((s) => s.getTime() === start.getTime())) {
      return { error: 'slot_unavailable', message: 'That time is not free. Offer other times from get_available_slots.' };
    }

    const { lead } = await upsertConversationLead({ businessId: business.id, conversationId, name, contact, serviceId: service.id });
    let appt;
    try {
      // mode 'visitor': only computed free slots; a race on the unique index → SLOT_TAKEN.
      // The lead moves to Won (D2 Fig. 14) inside bookAppointment.
      appt = await bookAppointment({ business, service, start, leadId: lead.id, mode: 'visitor', who: name });
    } catch (err) {
      return toToolError(err);
    }
    const when = appt.when;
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
  let booked = null; // last successful book_appointment result

  for (let round = 0; ; round += 1) {
    const lastRound = round >= MAX_TOOL_ROUNDS;
    let res;
    try {
      res = await chatCompletion({ messages, tools: TOOLS, toolChoice: lastRound ? 'none' : 'auto' });
    } catch (err) {
      // NFR-6: the appointment is already saved, so confirm it from the data instead of
      // telling the visitor to leave their details again.
      if (booked) return { text: `You're booked: ${booked.service}, ${booked.when}. See you then!`, ms, toolsUsed };
      throw err;
    }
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
      if (result?.booked) booked = result;
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
    }
  }
}
