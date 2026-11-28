import { adminClient } from '../config/supabase.js';
import { chatCompletion } from '../integrations/openai.js';
import { buildSystemPrompt } from './prompt.service.js';
import { logActivity } from './activity.service.js';

// Widget chat engine: OpenAI with tool calling, so the assistant can
//   capture_lead         → save the visitor as a lead
//   get_available_slots  → read free times for a service on a day
//   book_appointment     → book one of those times
// Tools never throw at the model: they return { error, message } so it can recover
// and explain the problem to the visitor in plain words.
//
// TODO(KAN-28, KAN-31, KAN-32): the slot maths and the lead/booking writes move to
// utils/slots.js, lead.service and booking.service; these tools will then call them.

const MAX_TOOL_ROUNDS = 3;
const SLOT_STEP_MINUTES = 30;
const MAX_DAYS_AHEAD = 60;
const MAX_SLOTS_RETURNED = 12;
const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

// ───────────── time helpers (business timezone aware, no dependencies) ─────────────

// Milliseconds the zone is ahead of UTC at the given instant.
function tzOffsetMs(date, timeZone) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(date)
      .map(({ type, value }) => [type, value]),
  );
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - date.getTime();
}

// "2026-12-01" + "09:30" in Asia/Karachi → the UTC instant of that wall-clock time.
export function zonedTimeToUtc(dateStr, hhmm, timeZone) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [h, min] = hhmm.split(':').map(Number);
  const wall = Date.UTC(y, m - 1, d, h, min);
  let ts = wall - tzOffsetMs(new Date(wall), timeZone);
  ts = wall - tzOffsetMs(new Date(ts), timeZone); // second pass settles DST edges
  return new Date(ts);
}

// The calendar date ("YYYY-MM-DD") of an instant, as seen in the business's timezone.
export const localDate = (date, timeZone) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);

const localTime = (date, timeZone) =>
  new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(date);

const localDayLabel = (date, timeZone) =>
  new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long', month: 'long', day: 'numeric' }).format(date);

const isDateStr = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

// Pure: opening hours + service length − booked appointments → free start times.
// booked: [{ start: Date, minutes: number }]
export function computeSlots({ hours = {}, timeZone = 'UTC', date, durationMinutes, booked = [], now = new Date(), step = SLOT_STEP_MINUTES }) {
  const [y, m, d] = date.split('-').map(Number);
  const ranges = hours[DAY_KEYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]] ?? [];
  const durMs = durationMinutes * 60_000;
  const busy = booked.map((b) => [b.start.getTime(), b.start.getTime() + b.minutes * 60_000]);
  const slots = [];

  for (const [open, close] of ranges) {
    const end = zonedTimeToUtc(date, close, timeZone).getTime();
    for (let t = zonedTimeToUtc(date, open, timeZone).getTime(); t + durMs <= end; t += step * 60_000) {
      if (t <= now.getTime()) continue;
      if (busy.some(([bs, be]) => t < be && bs < t + durMs)) continue;
      slots.push(new Date(t));
    }
  }
  return slots;
}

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
  // Appointments that could overlap this local day (±1 day covers any timezone).
  const from = new Date(zonedTimeToUtc(date, '00:00', tz).getTime() - 24 * 3_600_000).toISOString();
  const to = new Date(zonedTimeToUtc(date, '00:00', tz).getTime() + 48 * 3_600_000).toISOString();
  const rows = must(
    await adminClient
      .from('appointments')
      .select('scheduled_at, service:services(duration_minutes)')
      .eq('business_id', business.id)
      .eq('status', 'scheduled')
      .gte('scheduled_at', from)
      .lt('scheduled_at', to),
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

    await adminClient.from('leads').update({ status: 'won', status_changed_at: new Date().toISOString() }).eq('id', lead.id);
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
