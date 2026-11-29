import { z } from 'zod';

export const paidPlanSchema = z.object({ plan: z.enum(['starter', 'growth', 'pro']) }).strict();
