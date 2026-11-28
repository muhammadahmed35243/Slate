import { z } from 'zod';

export const TONES = ['friendly', 'professional', 'casual', 'formal'];

const assistant = {
  name: z.string().trim().min(2).max(60),
  tone: z.enum(TONES),
  greeting_message: z.string().trim().max(300).nullable(),
  is_active: z.boolean(),
};

export const createAssistantSchema = z.object(assistant).partial().required({ name: true }).strict();

export const updateAssistantSchema = z
  .object(assistant)
  .partial()
  .strict()
  .refine((d) => Object.keys(d).length > 0, { message: 'Nothing to update' });

const ids = z.array(z.string().uuid()).max(200);

// Replaces the full set of links (send [] to unlink everything).
export const linksSchema = z
  .object({ faqIds: ids, serviceIds: ids })
  .partial()
  .strict()
  .refine((d) => d.faqIds || d.serviceIds, { message: 'Send faqIds and/or serviceIds' });

export const assistantIdParams = z.object({ assistantId: z.string().uuid('Invalid assistant id') });

// POST /assistants/:id/preview: test the assistant without saving anything.
// "draft" lets the builder preview unsaved edits to name / tone / greeting.
export const previewSchema = z
  .object({
    message: z.string().trim().min(1).max(1000),
    history: z
      .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().trim().min(1).max(2000) }).strict())
      .max(20)
      .default([]),
    draft: z.object(assistant).partial().strict().optional(),
  })
  .strict();
