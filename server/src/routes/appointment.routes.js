import { Router } from 'express';
import { requireRole } from '../middlewares/requireRole.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  listAppointmentsQuery,
  slotsQuery,
  createAppointmentSchema,
  rescheduleSchema,
  appointmentIdParams,
} from '../validators/appointment.validator.js';
import * as appointment from '../controllers/appointment.controller.js';

// Mounted at /businesses/:businessId/appointments AFTER auth + loadBusiness.
// Role matrix (D1 §4.3): every member can view, book, reschedule, cancel; only owner/manager delete.
const router = Router({ mergeParams: true });
const byId = validate({ params: appointmentIdParams });

router.get('/', validate({ query: listAppointmentsQuery }), asyncHandler(appointment.list));
router.get('/slots', validate({ query: slotsQuery }), asyncHandler(appointment.slots)); // before /:appointmentId
router.post('/', validate({ body: createAppointmentSchema }), asyncHandler(appointment.create));
router.get('/:appointmentId', byId, asyncHandler(appointment.get));
router.patch('/:appointmentId', byId, validate({ body: rescheduleSchema }), asyncHandler(appointment.update));
router.post('/:appointmentId/cancel', byId, asyncHandler(appointment.cancel));
router.post('/:appointmentId/complete', byId, asyncHandler(appointment.complete));
router.delete('/:appointmentId', requireRole('owner', 'manager'), byId, asyncHandler(appointment.remove));

export default router;
