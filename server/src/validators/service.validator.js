import { z } from 'zod';

const service = {
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).nullable(),
  price: z.number().min(0).max(10_000_000).nullable(),
  duration_minutes: z.number().int().min(5).max(600),
};

export const createServiceSchema = z.object(service).partial().required({ name: true }).strict();

export const bulkServiceSchema = z.object({ items: z.array(createServiceSchema).min(1).max(50) }).strict();

export const updateServiceSchema = z
  .object(service)
  .partial()
  .strict()
  .refine((d) => Object.keys(d).length > 0, { message: 'Nothing to update' });

export const serviceIdParams = z.object({ serviceId: z.string().uuid('Invalid service id') });
