import { z } from 'zod';

// Ownership transfer isn't supported, so invites and role changes are manager/staff only.
const role = z.enum(['manager', 'staff']);

export const inviteSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Enter a valid email'),
    role: role.default('staff'),
  })
  .strict();

export const changeRoleSchema = z.object({ role }).strict();

export const memberIdParams = z.object({ memberId: z.string().uuid('Invalid member id') });
