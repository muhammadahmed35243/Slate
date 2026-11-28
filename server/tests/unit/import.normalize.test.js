import { normalizeImport, normalizeHours } from '../../src/services/import.service.js';

describe('normalizeHours', () => {
  test('keeps valid days, pads single-digit hours', () => {
    expect(normalizeHours({ mon: [['9:00', '17:00']], tue: [['09:00', '13:00'], ['14:00', '18:00']] })).toEqual({
      mon: [['09:00', '17:00']],
      tue: [['09:00', '13:00'], ['14:00', '18:00']],
    });
  });

  test('drops invalid days instead of failing', () => {
    expect(normalizeHours({ mon: [['18:00', '09:00']], wed: [['9am', '5pm']], fri: [] })).toEqual({});
  });

  test('handles garbage input', () => {
    expect(normalizeHours(null)).toEqual({});
    expect(normalizeHours('Mon-Fri 9-5')).toEqual({});
  });
});

describe('normalizeImport', () => {
  const raw = {
    name: '  Sunrise   Dental ',
    category: 'Dental clinic',
    phone: '+92 51 1234567',
    address: 'F-7 Markaz, Islamabad',
    hours: { mon: [['09:00', '17:00']] },
    services: [
      { name: 'Teeth cleaning', price: 'Rs. 3,500', duration_minutes: 45 },
      { name: 'Checkup', price: 1500 },
      { name: '', price: 10 },
    ],
    faqs: [
      { question: 'Do you take walk-ins?', answer: 'Yes, until 4pm.' },
      { question: 'No answer', answer: '' },
    ],
  };

  test('maps to business / services / faqs shapes', () => {
    const out = normalizeImport(raw, 'https://sunrise.example', 'Sunrise Dental | Home');
    expect(out.business).toEqual({
      name: 'Sunrise Dental',
      category: 'Dental clinic',
      website_url: 'https://sunrise.example',
      phone: '+92 51 1234567',
      address: 'F-7 Markaz, Islamabad',
      hours: { mon: [['09:00', '17:00']] },
    });
    expect(out.services).toEqual([
      { name: 'Teeth cleaning', description: null, price: 3500, duration_minutes: 45 },
      { name: 'Checkup', description: null, price: 1500, duration_minutes: 30 },
    ]);
    expect(out.faqs).toEqual([{ question: 'Do you take walk-ins?', answer: 'Yes, until 4pm.' }]);
  });

  test('falls back to page title when name missing', () => {
    const out = normalizeImport({}, 'https://x.example', 'Acme Salon');
    expect(out.business.name).toBe('Acme Salon');
    expect(out.services).toEqual([]);
    expect(out.faqs).toEqual([]);
  });
});
