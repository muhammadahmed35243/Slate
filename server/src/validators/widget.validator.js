import { z } from 'zod';

export const widgetKeyParams = z.object({
  widgetKey: z.string().regex(/^wk_[0-9a-f]{24}$/, 'Invalid widget key'),
});

export const conversationParams = widgetKeyParams.extend({
  conversationId: z.string().uuid('Invalid conversation id'),
});

export const startConversationSchema = z
  .object({
    visitor_name: z.string().trim().min(1).max(100).optional(),
    visitor_contact: z.string().trim().min(3).max(150).optional(),
  })
  .strict();

export const sendMessageSchema = z.object({ content: z.string().trim().min(1).max(1000) }).strict();

export const photoCaptionSchema = z.object({ caption: z.string().trim().max(1000).optional() }).strict();

export const pollQuery = z.object({ after: z.string().datetime({ offset: true }).optional() });


// Non-AI slot picker (KAN-33): the widget lists free times and books one directly.
export const publicSlotsQuery = z.object({
  serviceId: z.string().uuid('Invalid service id'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
});

export const publicBookingSchema = z
  .object({
    service_id: z.string().uuid('Invalid service id'),
    start: z.string().datetime({ offset: true, message: 'Use the "start" value from /slots' }),
    name: z.string().trim().min(1).max(120),
    contact: z.string().trim().min(5, 'Enter a phone number or email').max(120),
    // Optional: link the booking to the visitor's chat (needs X-Visitor-Token).
    conversation_id: z.string().uuid('Invalid conversation id').optional(),
  })
  .strict();
