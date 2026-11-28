import { z } from 'zod';

const faq = {
  question: z.string().trim().min(3).max(300),
  answer: z.string().trim().min(1).max(2000),
};

export const createFaqSchema = z.object(faq).strict();

export const bulkFaqSchema = z.object({ items: z.array(createFaqSchema).min(1).max(50) }).strict();

export const updateFaqSchema = z
  .object(faq)
  .partial()
  .strict()
  .refine((d) => Object.keys(d).length > 0, { message: 'Nothing to update' });

export const listFaqQuery = z.object({ search: z.string().trim().max(100).optional() });

export const faqIdParams = z.object({ faqId: z.string().uuid('Invalid FAQ id') });
