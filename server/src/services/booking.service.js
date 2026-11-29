import { adminClient } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import { computeSlots, dayWindow, localDate, isDateStr, formatDay, formatTime } from '../utils/slots.js';
import { pathTo } from '../utils/leadStateMachine.js';
import { logActivity } from './activity.service.js';

// The one booking engine, shared by:
//   - staff Appointments API      (KAN-32)
//   - chat tools in the widget    (KAN-25)
//   - public widget slot picker   (KAN-33)
// Rules (NFR-6, no double booking):
//   - visitors may only book a computed free slot (opening hours, whole service fits)
//   - staff may book any future time that does not overlap another appointment
//     (e.g. a special after-hours visit)
//   - the unique index (business_id, scheduled_at) where status='scheduled' is the last
//     line of defence: a race becomes 409 SLOT_TAKEN

export const MAX_DAYS_AHEAD = 60;
const DEFAULT_MINUTES = 30;

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

const tzOf = (business) => business.timezone || 'UTC';

// Booking window for a local date: today … today + 60 days. Throws 400 with a code.
export function assertBookableDate(date, business) {
  if (!isDateStr(date)) throw new AppError('Use the date format YYYY-MM-DD', 400, 'INVALID_DATE');
  const tz = tzOf(business);
  const today = localDate(new Date(), tz);
  if (date < today) throw new AppError(`That date has passed. Today is ${today}.`, 400, 'DATE_IN_PAST', { today });
  const last = localDate(new Date(Date.now() + MAX_DAYS_AHEAD * 86_400_000), tz);
  if (date > last) throw new AppError(`Bookings open up to ${MAX_DAYS_AHEAD} days ahead`, 400, 'DATE_TOO_FAR', { last });
}

// Scheduled appointments touching a local day, as { id, start, minutes }.
async function bookedOn(business, date, { excludeId } = {}) {
  const { from, to } = dayWindow(date, tzOf(business));
  let q = adminClient
    .from('appointments')
    .select('id, scheduled_at, service:services(duration_minutes)')
    .eq('business_id', business.id)
    .eq('status', 'scheduled')
    .gte('scheduled_at', from.toISOString())
    .lt('scheduled_at', to.toISOString());
  if (excludeId) q = q.neq('id', excludeId);
  return must(await q).map((r) => ({
    id: r.id,
    start: new Date(r.scheduled_at),
    minutes: r.service?.duration_minutes ?? DEFAULT_MINUTES,
  }));
}

// Free start times (Date[]) for a service on a local date. No date-range check here.
export async function getFreeSlots(business, service, date, { excludeId } = {}) {
  return computeSlots({
    hours: business.hours,
    timeZone: tzOf(business),
    date,
    durationMinutes: service.duration_minutes ?? DEFAULT_MINUTES,
    booked: await bookedOn(business, date, { excludeId }),
  });
}

// For APIs: { date, service, slots: [{ start, time }] } with the date window enforced.
export async function listSlots(business, service, date) {
  assertBookableDate(date, business);
  const tz = tzOf(business);
  const slots = await getFreeSlots(business, service, date);
  return {
    date,
    service: { id: service.id, name: service.name, duration_minutes: service.duration_minutes ?? DEFAULT_MINUTES },
    slots: slots.map((s) => ({ start: s.toISOString(), time: formatTime(s, tz) })),
  };
}

export async function loadService(businessId, serviceId) {
  const service = must(
    await adminClient.from('services').select('id, name, price, duration_minutes').eq('business_id', businessId).eq('id', serviceId).maybeSingle(),
  );
  if (!service) throw AppError.badRequest('Service does not belong to this business');
  return service;
}

// Checks a start time for a booking. mode 'visitor' = must be a computed slot;
// mode 'staff' = any future time without overlap.
async function assertTimeFree(business, service, start, { mode, excludeId }) {
  if (Number.isNaN(start.getTime())) throw new AppError('Invalid start time', 400, 'INVALID_START');
  if (start.getTime() <= Date.now()) throw new AppError('That time has already passed', 400, 'DATE_IN_PAST');
  const date = localDate(start, tzOf(business));
  assertBookableDate(date, business);

  if (mode === 'visitor') {
    const free = await getFreeSlots(business, service, date, { excludeId });
    if (!free.some((s) => s.getTime() === start.getTime())) {
      throw new AppError('That time is not available', 409, 'SLOT_UNAVAILABLE');
    }
    return;
  }
  const minutes = service.duration_minutes ?? DEFAULT_MINUTES;
  const s = start.getTime();
  const e = s + minutes * 60_000;
  const clash = (await bookedOn(business, date, { excludeId })).find((b) => s < b.start.getTime() + b.minutes * 60_000 && b.start.getTime() < e);
  if (clash) throw new AppError('That time overlaps another appointment', 409, 'SLOT_UNAVAILABLE', { appointment_id: clash.id });
}

const describe = (business, service, start) => `${service.name} on ${formatDay(start, tzOf(business))} at ${formatTime(start, tzOf(business))}`;

// Booking an appointment makes its lead Won along a legal route (new → contacted → won).
async function markLeadWon(leadId) {
  if (!leadId) return;
  const lead = must(await adminClient.from('leads').select('status').eq('id', leadId).maybeSingle());
  if (lead && pathTo(lead.status, 'won')?.length) {
    must(await adminClient.from('leads').update({ status: 'won' }).eq('id', leadId).eq('status', lead.status));
  }
}

// Creates a scheduled appointment. Returns the inserted row.
export async function bookAppointment({ business, service, start, leadId = null, actorId = null, mode = 'staff', who }) {
  await assertTimeFree(business, service, start, { mode });

  const { data, error } = await adminClient
    .from('appointments')
    .insert({ business_id: business.id, lead_id: leadId, service_id: service.id, scheduled_at: start.toISOString() })
    .select('id, scheduled_at, status')
    .single();
  if (error?.code === '23505') throw new AppError('That time was just booked by someone else', 409, 'SLOT_TAKEN');
  if (error) throw error;

  await markLeadWon(leadId);
  await logActivity(business.id, actorId, 'appointment.booked', `${who ? `${who} booked ` : 'Booked '}${describe(business, service, start)}`);
  return { ...data, when: `${formatDay(start, tzOf(business))} at ${formatTime(start, tzOf(business))}` };
}

// Moves a scheduled appointment (and/or changes its service). Staff rules apply.
export async function rescheduleAppointment({ business, appointment, service, start, actorId }) {
  if (appointment.status !== 'scheduled') {
    throw new AppError(`A ${appointment.status} appointment cannot be changed`, 409, 'NOT_SCHEDULED');
  }
  await assertTimeFree(business, service, start, { mode: 'staff', excludeId: appointment.id });

  const { error } = await adminClient
    .from('appointments')
    .update({ scheduled_at: start.toISOString(), service_id: service.id })
    .eq('id', appointment.id)
    .eq('status', 'scheduled');
  if (error?.code === '23505') throw new AppError('That time was just booked by someone else', 409, 'SLOT_TAKEN');
  if (error) throw error;
  await logActivity(business.id, actorId, 'appointment.rescheduled', `Moved to ${describe(business, service, start)}`);
}
