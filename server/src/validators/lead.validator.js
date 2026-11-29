import { z } from 'zod';
import { LEAD_STATUSES } from '../utils/leadStateMachine.js';

const uuid = (msg) => z.string().uuid(msg);
const fields = {
  name: z.string().trim().min(1).max(120),
  contact: z.string().trim().min(3).max(120).nullable(),
  service_id: uuid('Invalid service id').nullable(),
  notes: z.string().trim().max(2000).nullable(),
};

// Status filter: one or several, e.g. ?status=new or ?status=new,contacted
const statusList = z
  .string()
  .trim()
  .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean))
  .pipe(z.array(z.enum(LEAD_STATUSES)).min(1));

export const listLeadsQuery = z.object({
  status: statusList.optional(),
  search: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

// Manual lead (e.g. a walk-in or phone call). New leads always start as "new".
export const createLeadSchema = z
  .object({ ...fields, conversation_id: uuid('Invalid conversation id').nullable() })
  .partial()
  .required({ name: true })
  .strict();

export const updateLeadSchema = z
  .object({ ...fields, status: z.enum(LEAD_STATUSES) })
  .partial()
  .strict()
  .refine((d) => Object.keys(d).length > 0, { message: 'Nothing to update' });

export const leadIdParams = z.object({ leadId: uuid('Invalid lead id') });
