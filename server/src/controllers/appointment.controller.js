import * as appointmentService from '../services/appointment.service.js';

const apid = (req) => req.valid.params.appointmentId;

// GET /businesses/:businessId/appointments?from&to&status&lead_id&limit
export const list = async (req, res) => {
  res.json(await appointmentService.listAppointments(req.business.id, req.valid.query));
};

// GET /businesses/:businessId/appointments/slots?serviceId&date
export const slots = async (req, res) => {
  res.json(await appointmentService.slots(req.business, req.valid.query));
};

// GET /businesses/:businessId/appointments/:appointmentId
export const get = async (req, res) => {
  res.json(await appointmentService.getAppointment(req.business.id, apid(req)));
};

// POST /businesses/:businessId/appointments
export const create = async (req, res) => {
  res.status(201).json(await appointmentService.createAppointment(req.business, req.valid.body, req.user.id));
};

// PATCH /businesses/:businessId/appointments/:appointmentId  (reschedule)
export const update = async (req, res) => {
  res.json(await appointmentService.updateAppointment(req.business, apid(req), req.valid.body, req.user.id));
};

// POST /businesses/:businessId/appointments/:appointmentId/cancel
export const cancel = async (req, res) => {
  res.json(await appointmentService.setStatus(req.business, apid(req), 'cancelled', req.user.id));
};

// POST /businesses/:businessId/appointments/:appointmentId/complete
export const complete = async (req, res) => {
  res.json(await appointmentService.setStatus(req.business, apid(req), 'completed', req.user.id));
};

// DELETE /businesses/:businessId/appointments/:appointmentId
export const remove = async (req, res) => {
  await appointmentService.deleteAppointment(req.business.id, apid(req), req.user.id);
  res.status(204).end();
};
