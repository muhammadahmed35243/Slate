import { z } from 'zod';

const isoDate = z
  .string()
  .trim()
  .refine((s) => !Number.isNaN(Date.parse(s)), 'Use an ISO date, e.g. 2026-12-01 or 2026-12-01T09:00:00Z');

export const listConversationsQuery = z
  .object({
    channel: z.enum(['chat', 'voice']).optional(),
    status: z.enum(['open', 'resolved']).optional(),
    from: isoDate.optional(), // started_at >= from
    to: isoDate.optional(), // started_at <  to
    search: z.string().trim().max(100).optional(), // visitor name/contact or message text
    limit: z.coerce.number().int().min(1).max(100).default(50),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .refine((q) => !q.from || !q.to || Date.parse(q.from) < Date.parse(q.to), { message: '"from" must be before "to"', path: ['from'] });

export const conversationIdParams = z.object({ conversationId: z.string().uuid('Invalid conversation id') });

export const updateConversationSchema = z
  .object({
    status: z.enum(['open', 'resolved']),
    notes: z.string().trim().max(2000).nullable(),
  })
  .partial()
  .strict()
  .refine((d) => Object.keys(d).length > 0, { message: 'Nothing to update' });

export const staffReplySchema = z.object({ content: z.string().trim().min(1, 'Message is empty').max(2000) }).strict();
