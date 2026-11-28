import { adminClient } from '../config/supabase.js';
import { listActivity } from './activity.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// "2026-11-28" for a timestamp, in the business's own timezone.
export const dayKey = (iso, timeZone) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(iso),
  );

// % change vs previous period; null when there is nothing to compare against.
export const pctChange = (current, previous) =>
  previous === 0 ? (current === 0 ? 0 : null) : Math.round(((current - previous) / previous) * 1000) / 10;

const stat = (current, previous) => ({ current, previous, change_pct: pctChange(current, previous) });

const avg = (nums) => (nums.length ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length) : null);

async function rows(table, columns, businessId, since, dateCol = 'created_at') {
  const { data, error } = await adminClient
    .from(table)
    .select(columns)
    .eq('business_id', businessId)
    .gte(dateCol, since)
    .limit(10000);
  if (error) throw error;
  return data;
}

// Pure aggregation, unit-testable without a database.
export function buildOverview({ now, timeZone, conversations, leads, appointments, messages }) {
  const start = now - 7 * DAY_MS;
  const prevStart = now - 14 * DAY_MS;
  const inCur = (iso) => new Date(iso).getTime() >= start;
  const inPrev = (iso) => {
    const t = new Date(iso).getTime();
    return t >= prevStart && t < start;
  };
  const count = (list, col, pred) => list.filter((r) => pred(r[col])).length;

  const curLeads = leads.filter((l) => inCur(l.created_at));
  const prevLeads = leads.filter((l) => inPrev(l.created_at));
  const conversion = (list) => (list.length ? Math.round((list.filter((l) => l.status === 'won').length / list.length) * 1000) / 10 : 0);

  const responseMs = (pred) => avg(messages.filter((m) => m.response_ms != null && pred(m.created_at)).map((m) => m.response_ms));

  // Daily series for the last 7 days (oldest → newest), keyed in business time.
  const days = [];
  for (let i = 6; i >= 0; i--) days.push(dayKey(now - i * DAY_MS, timeZone));
  const series = Object.fromEntries(days.map((d) => [d, { date: d, conversations: 0, leads: 0, appointments: 0 }]));
  const bump = (list, col, field) =>
    list.forEach((r) => {
      const k = dayKey(r[col], timeZone);
      if (series[k]) series[k][field]++;
    });
  bump(conversations, 'started_at', 'conversations');
  bump(leads, 'created_at', 'leads');
  bump(appointments, 'created_at', 'appointments');

  return {
    period: { from: new Date(start).toISOString(), to: new Date(now).toISOString(), timezone: timeZone },
    stats: {
      conversations: stat(count(conversations, 'started_at', inCur), count(conversations, 'started_at', inPrev)),
      leads: stat(curLeads.length, prevLeads.length),
      appointments_booked: stat(count(appointments, 'created_at', inCur), count(appointments, 'created_at', inPrev)),
      conversion_rate: stat(conversion(curLeads), conversion(prevLeads)),
      avg_response_ms: stat(responseMs(inCur), responseMs(inPrev)),
    },
    channels: {
      chat: conversations.filter((c) => inCur(c.started_at) && c.channel === 'chat').length,
      voice: conversations.filter((c) => inCur(c.started_at) && c.channel === 'voice').length,
    },
    chart: days.map((d) => series[d]),
  };
}

export async function getOverview(business, now = Date.now()) {
  const since = new Date(now - 14 * DAY_MS).toISOString();
  const bid = business.id;

  const [conversations, leads, appointments, messages, pipeline, upcoming, activity] = await Promise.all([
    rows('conversations', 'id, channel, started_at', bid, since, 'started_at'),
    rows('leads', 'id, status, created_at', bid, since),
    rows('appointments', 'id, status, created_at', bid, since),
    adminClient
      .from('messages')
      .select('response_ms, created_at')
      .eq('business_id', bid)
      .eq('sender', 'assistant')
      .gte('created_at', since)
      .not('response_ms', 'is', null)
      .limit(10000)
      .then(({ data, error }) => {
        if (error) throw error;
        return data;
      }),
    adminClient
      .from('leads')
      .select('status')
      .eq('business_id', bid)
      .then(({ data, error }) => {
        if (error) throw error;
        return data.reduce((acc, l) => ({ ...acc, [l.status]: (acc[l.status] ?? 0) + 1 }), {
          new: 0,
          contacted: 0,
          won: 0,
          lost: 0,
        });
      }),
    adminClient
      .from('appointments')
      .select('id, scheduled_at, status, lead:leads(name, contact), service:services(name, duration_minutes)')
      .eq('business_id', bid)
      .eq('status', 'scheduled')
      .gte('scheduled_at', new Date(now).toISOString())
      .order('scheduled_at')
      .limit(5)
      .then(({ data, error }) => {
        if (error) throw error;
        return data;
      }),
    listActivity(bid, 10),
  ]);

  return {
    ...buildOverview({ now, timeZone: business.timezone || 'UTC', conversations, leads, appointments, messages }),
    pipeline,
    upcoming_appointments: upcoming,
    recent_activity: activity,
  };
}
