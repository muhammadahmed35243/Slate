import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().default(5000),
  CLIENT_URL: z.string().url().default('http://localhost:3000'),
  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default('gpt-4o-mini'),
  // Lead expiry job (KAN-34): New leads with no follow-up for this many days become Lost.
  LEAD_EXPIRY_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  LEAD_EXPIRY_CRON: z.string().default('0 * * * *'), // hourly
  // Vapi voice (KAN-36/42). VAPI_API_KEY is the PRIVATE key (server only);
  // VAPI_PUBLIC_KEY is the browser key the widget's Call button uses.
  VAPI_API_KEY: z.string().optional(),
  VAPI_PUBLIC_KEY: z.string().optional(),
  VAPI_WEBHOOK_SECRET: z.string().optional(),
  // Sync the Vapi assistant automatically when an assistant is saved (never under tests).
  VAPI_AUTO_SYNC: z.enum(['true', 'false']).default('true'),
  // Public https URL of this API (e.g. an ngrok or Render URL), so Vapi/Stripe can reach webhooks.
  PUBLIC_API_URL: z.string().url().optional(),
  FIRECRAWL_API_KEY: z.string().optional(),
  GOOGLE_MAPS_API_KEY: z.string().optional(),
  // Stripe (KAN-36/41). Test mode only outside production: see the check below.
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_PRICE_STARTER: z.string().optional(),
  STRIPE_PRICE_GROWTH: z.string().optional(),
  STRIPE_PRICE_PRO: z.string().optional(),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

// Safety: never run development or tests against a LIVE Stripe account (real money).
if (parsed.data.NODE_ENV !== 'production' && parsed.data.STRIPE_SECRET_KEY?.startsWith('sk_live_')) {
  console.error('Refusing to start: STRIPE_SECRET_KEY is a LIVE key. Use an sk_test_ key outside production.');
  process.exit(1);
}

export const env = parsed.data;
