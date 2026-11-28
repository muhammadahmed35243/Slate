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

export const pollQuery = z.object({ after: z.string().datetime({ offset: true }).optional() });

