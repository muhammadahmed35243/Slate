import { z } from 'zod';

const isoDateTime = z.string().datetime({ offset: true, message: 'Use an ISO date-time, e.g. 2026-12-01T09:00:00Z' });
const isoDate = z
  .string()
  .trim()
  .refine((s) => !Number.isNaN(Date.parse(s)), 'Use an ISO date, e.g. 2026-12-01');
const uuid = (msg) => z.string().uuid(msg);

export const listAppointmentsQuery = z
  .object({
    from: isoDate.optional(), // scheduled_at >= from
    to: isoDate.optional(), // scheduled_at <  to
    status: z.enum(['scheduled', 'cancelled', 'completed']).optional(),
    lead_id: uuid('Invalid lead id').optional(),
    limit: z.coerce.number().int().min(1).max(500).default(200),
  })
  .refine((q) => !q.from || !q.to || Date.parse(q.from) < Date.parse(q.to), { message: '"from" must be before "to"', path: ['from'] });

export const slotsQuery = z.object({
  serviceId: uuid('Invalid service id'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
});

export const createAppointmentSchema = z
  .object({
    service_id: uuid('Invalid service id'),
    scheduled_at: isoDateTime,
    lead_id: uuid('Invalid lead id').nullable().optional(),
  })
  .strict();

export const rescheduleSchema = z
  .object({ scheduled_at: isoDateTime, service_id: uuid('Invalid service id') })
  .partial()
  .strict()
  .refine((d) => Object.keys(d).length > 0, { message: 'Nothing to update' });

export const appointmentIdParams = z.object({ appointmentId: uuid('Invalid appointment id') });
