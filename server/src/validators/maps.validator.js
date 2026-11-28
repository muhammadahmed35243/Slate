import { z } from 'zod';

const sessionToken = z.string().trim().max(100).optional();

export const autocompleteQuery = z.object({
  q: z.string().trim().min(2, 'Type at least 2 characters').max(200),
  sessionToken,
});

export const placeParams = z.object({
  placeId: z.string().trim().min(5).max(300).regex(/^[\w-]+$/, 'Invalid place id'),
});

export const placeQuery = z.object({ sessionToken });

export const widgetMapParams = z.object({
  widgetKey: z.string().regex(/^wk_[0-9a-f]{24}$/, 'Invalid widget key'),
});

export const widgetMapQuery = z.object({
  w: z.coerce.number().int().min(100).max(640).default(400),
  h: z.coerce.number().int().min(100).max(640).default(200),
});
