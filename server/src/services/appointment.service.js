import { adminClient } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import { formatDay, formatTime } from '../utils/slots.js';
import { logActivity } from './activity.service.js';
import { bookAppointment, rescheduleAppointment, loadService, listSlots } from './booking.service.js';

// Appointments screen (mockup 07, list/week view). Booking rules live in booking.service.

const FIELDS =
  'id, scheduled_at, status, created_at, service:services(id, name, price, duration_minutes), lead:leads(id, name, contact, status)';

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

async function findAppointment(businessId, appointmentId) {
  const row = must(
    await adminClient
      .from('appointments')
      .select('id, status, scheduled_at, service_id')
      .eq('business_id', businessId)
      .eq('id', appointmentId)
      .maybeSingle(),
  );
  if (!row) throw AppError.notFound('Appointment not found');
  return row;
}

// GET /businesses/:bid/appointments?from&to&status&lead_id&limit
export async function listAppointments(businessId, { from, to, status, lead_id: leadId, limit }) {
  let q = adminClient.from('appointments').select(FIELDS).eq('business_id', businessId).order('scheduled_at').limit(limit);
  if (from) q = q.gte('scheduled_at', new Date(from).toISOString());
  if (to) q = q.lt('scheduled_at', new Date(to).toISOString());
  if (status) q = q.eq('status', status);
  if (leadId) q = q.eq('lead_id', leadId);
  return must(await q);
}

export async function getAppointment(businessId, appointmentId) {
  const row = must(await adminClient.from('appointments').select(FIELDS).eq('business_id', businessId).eq('id', appointmentId).maybeSingle());
  if (!row) throw AppError.notFound('Appointment not found');
  return row;
}

// GET /businesses/:bid/appointments/slots?serviceId&date
export async function slots(business, { serviceId, date }) {
  return listSlots(business, await loadService(business.id, serviceId), date);
}

// POST /businesses/:bid/appointments  { service_id, scheduled_at, lead_id? }
export async function createAppointment(business, body, actorId) {
  const service = await loadService(business.id, body.service_id);
  let who;
  if (body.lead_id) {
    const lead = must(await adminClient.from('leads').select('id, name').eq('business_id', business.id).eq('id', body.lead_id).maybeSingle());
    if (!lead) throw AppError.badRequest('Lead does not belong to this business');
    who = lead.name;
  }
  const appt = await bookAppointment({ business, service, start: new Date(body.scheduled_at), leadId: body.lead_id ?? null, actorId, mode: 'staff', who });
  return getAppointment(business.id, appt.id);
}

// PATCH /businesses/:bid/appointments/:apid  { scheduled_at?, service_id? }  (reschedule)
export async function updateAppointment(business, appointmentId, changes, actorId) {
  const appointment = await findAppointment(business.id, appointmentId);
  const service = await loadService(business.id, changes.service_id ?? appointment.service_id);
  const start = new Date(changes.scheduled_at ?? appointment.scheduled_at);
  await rescheduleAppointment({ business, appointment, service, start, actorId });
  return getAppointment(business.id, appointmentId);
}

// POST /businesses/:bid/appointments/:apid/cancel | /complete
export async function setStatus(business, appointmentId, status, actorId) {
  const appointment = await findAppointment(business.id, appointmentId);
  if (appointment.status !== 'scheduled') {
    throw new AppError(`A ${appointment.status} appointment cannot be ${status}`, 409, 'NOT_SCHEDULED');
  }
  if (status === 'completed' && new Date(appointment.scheduled_at).getTime() > Date.now()) {
    throw new AppError('An appointment can only be completed after it starts', 409, 'NOT_STARTED');
  }
  must(await adminClient.from('appointments').update({ status }).eq('id', appointmentId).eq('status', 'scheduled'));
  const tz = business.timezone || 'UTC';
  const when = new Date(appointment.scheduled_at);
  await logActivity(business.id, actorId, `appointment.${status}`, `Appointment on ${formatDay(when, tz)} at ${formatTime(when, tz)} ${status}`);
  return getAppointment(business.id, appointmentId);
}

// DELETE /businesses/:bid/appointments/:apid
export async function deleteAppointment(businessId, appointmentId, actorId) {
  const deleted = must(await adminClient.from('appointments').delete().eq('business_id', businessId).eq('id', appointmentId).select('id').maybeSingle());
  if (!deleted) throw AppError.notFound('Appointment not found');
  await logActivity(businessId, actorId, 'appointment.deleted', 'Appointment deleted');
}
