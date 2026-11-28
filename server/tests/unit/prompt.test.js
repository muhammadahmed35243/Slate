import { buildSystemPrompt, formatHours, greetingFor } from '../../src/services/prompt.service.js';

const business = {
  name: 'Sunrise Dental',
  category: 'Dental clinic',
  address: 'Plot 12, F-7 Markaz, Islamabad',
  phone: '+92 51 2345678',
  timezone: 'Asia/Karachi',
  hours: { mon: [['09:00', '13:00'], ['14:00', '18:00']], sat: [['10:00', '14:30']] },
};
const assistant = {
  name: 'Sunny',
  tone: 'professional',
  greeting_message: '',
  services: [{ name: 'Teeth Cleaning', price: 3500, duration_minutes: 45 }, { name: 'Consultation', price: null }],
  faqs: [{ question: 'Is parking available?', answer: 'Yes, free parking in front.' }],
};

test('formatHours lists every day, closed days included, in 12h time', () => {
  const out = formatHours(business.hours);
  expect(out).toContain('- Monday: 9am to 1pm, 2pm to 6pm');
  expect(out).toContain('- Saturday: 10am to 2:30pm');
  expect(out).toContain('- Sunday: closed');
  expect(out.split('\n')).toHaveLength(7);
});

test('system prompt contains business facts, services, FAQs and rules', () => {
  const p = buildSystemPrompt({ business, assistant, now: new Date('2026-11-28T10:00:00Z') });
  expect(p).toContain('You are Sunny, the virtual front-desk assistant for Sunrise Dental, a dental clinic.');
  expect(p).toContain('polite, clear and efficient');
  expect(p).toContain('Saturday, November 28, 2026 at 3:00 PM (Asia/Karachi)');
  expect(p).toContain('- Address: Plot 12, F-7 Markaz, Islamabad');
  expect(p).toContain('- Teeth Cleaning: Rs 3,500, about 45 minutes');
  expect(p).toContain('- Consultation: price on request, about 30 minutes');
  expect(p).toContain('Q: Is parking available?\nA: Yes, free parking in front.');
  expect(p).toContain('Never invent prices');
  expect(p).not.toContain('undefined');
});

test('missing optional data is handled', () => {
  const p = buildSystemPrompt({ business: { name: 'Bare Biz' }, assistant: { name: 'Bot' } });
  expect(p).toContain('You are Bot, the virtual front-desk assistant for Bare Biz.');
  expect(p).toContain('No services listed');
  expect(p).toContain('(none)');
  expect(p).not.toMatch(/undefined|null/);
});

test('greeting falls back to a default', () => {
  expect(greetingFor(assistant, business)).toBe("Hi! I'm Sunny from Sunrise Dental. How can I help you today?");
  expect(greetingFor({ ...assistant, greeting_message: 'Welcome!' }, business)).toBe('Welcome!');
});
