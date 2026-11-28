import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

// Firecrawl v2 /scrape with JSON extraction: turns a business website into
// structured data for the onboarding wizard. Nothing is saved here.

const TIMEOUT_MS = 60000;

const DAY = { type: 'array', items: { type: 'array', items: { type: 'string' } } };

export const extractionSchema = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    category: { type: 'string', description: 'Short business type, e.g. "Dental clinic", "Salon", "Restaurant"' },
    phone: { type: 'string' },
    address: { type: 'string' },
    hours: {
      type: 'object',
      description:
        'Opening hours per day in 24h HH:MM, e.g. {"mon":[["09:00","17:00"]]}. Omit closed or unknown days.',
      properties: { mon: DAY, tue: DAY, wed: DAY, thu: DAY, fri: DAY, sat: DAY, sun: DAY },
    },
    services: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          description: { type: 'string' },
          price: { type: 'number', description: 'Numeric price only, no currency symbol' },
          duration_minutes: { type: 'number' },
        },
        required: ['name'],
      },
    },
    faqs: {
      type: 'array',
      items: {
        type: 'object',
        properties: { question: { type: 'string' }, answer: { type: 'string' } },
        required: ['question', 'answer'],
      },
    },
  },
};

const PROMPT =
  'Extract this business\'s public details: name, business category, phone, street address, ' +
  'weekly opening hours, the services it offers (with prices and durations if shown) and any FAQs. ' +
  'Leave a field empty if the site does not state it. Do not invent values.';

export async function scrapeBusiness(url) {
  if (!env.FIRECRAWL_API_KEY) {
    throw new AppError('Website import is not configured', 503, 'SERVICE_UNAVAILABLE');
  }

  let res;
  try {
    res = await fetch('https://api.firecrawl.dev/v2/scrape', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.FIRECRAWL_API_KEY}` },
      body: JSON.stringify({
        url,
        onlyMainContent: true,
        formats: [{ type: 'json', schema: extractionSchema, prompt: PROMPT }],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    if (err.name === 'TimeoutError') throw new AppError('Website took too long to read', 504, 'UPSTREAM_TIMEOUT');
    throw new AppError('Website import failed', 502, 'UPSTREAM_ERROR');
  }

  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.success) {
    console.error('Firecrawl error:', res.status, body.error);
    if (res.status === 402 || res.status === 429) {
      throw new AppError('Website import is temporarily unavailable', 503, 'SERVICE_UNAVAILABLE');
    }
    throw new AppError('Could not read that website', 422, 'IMPORT_FAILED');
  }

  return { data: body.data?.json ?? {}, title: body.data?.metadata?.title ?? null };
}
