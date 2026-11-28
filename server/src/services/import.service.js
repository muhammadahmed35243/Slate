import { scrapeBusiness } from '../integrations/firecrawl.js';
import { hoursSchema } from '../validators/business.validator.js';

const clean = (v, max) => {
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(/\s+/g, ' ');
  return s ? s.slice(0, max) : null;
};

const num = (v, { min = 0, max = Infinity } = {}) => {
  // "Rs. 3,500" → 3500: take the first number in the text, drop thousands commas
  const n = typeof v === 'string' ? Number(v.match(/\d[\d,]*(\.\d+)?/)?.[0]?.replace(/,/g, '') ?? NaN) : v;
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};

// Pads "9:00" → "09:00" so the strict hours validator accepts it.
const padTime = (t) => (typeof t === 'string' && /^\d:\d\d$/.test(t.trim()) ? `0${t.trim()}` : t?.trim?.() ?? t);

export function normalizeHours(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const out = {};
  for (const day of ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) {
    if (!Array.isArray(raw[day])) continue;
    const ranges = raw[day]
      .filter((r) => Array.isArray(r) && r.length === 2)
      .map(([a, b]) => [padTime(a), padTime(b)]);
    const parsed = hoursSchema.safeParse({ [day]: ranges });
    if (parsed.success && ranges.length) out[day] = ranges; // drop days the AI got wrong
  }
  return out;
}

// Turns raw Firecrawl output into the exact shapes our create APIs accept.
export function normalizeImport(raw, url, title) {
  const services = (Array.isArray(raw.services) ? raw.services : [])
    .map((s) => ({
      name: clean(s?.name, 120),
      description: clean(s?.description, 500),
      price: num(s?.price, { max: 1e7 }),
      duration_minutes: num(s?.duration_minutes, { min: 5, max: 600 }) ?? 30,
    }))
    .filter((s) => s.name)
    .slice(0, 30);

  const faqs = (Array.isArray(raw.faqs) ? raw.faqs : [])
    .map((f) => ({ question: clean(f?.question, 300), answer: clean(f?.answer, 2000) }))
    .filter((f) => f.question && f.answer)
    .slice(0, 30);

  return {
    business: {
      name: clean(raw.name, 120) ?? clean(title, 120),
      category: clean(raw.category, 60),
      website_url: url,
      phone: clean(raw.phone, 30),
      address: clean(raw.address, 300),
      hours: normalizeHours(raw.hours),
    },
    services,
    faqs,
  };
}

// POST /businesses/import: preview only, the owner reviews before anything is saved.
export async function importFromWebsite(url) {
  const { data, title } = await scrapeBusiness(url);
  return normalizeImport(data, url, title);
}
