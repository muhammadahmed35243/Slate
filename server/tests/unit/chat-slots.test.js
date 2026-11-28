import { computeSlots, zonedTimeToUtc, localDate } from '../../src/services/chat.service.js';

// 2026-12-07 is a Monday. Asia/Karachi is UTC+5 all year.
const MON = '2026-12-07';
const longAgo = new Date('2026-01-01T00:00:00Z');
const iso = (slots) => slots.map((s) => s.toISOString());

describe('zonedTimeToUtc / localDate', () => {
  test('converts business wall-clock time to UTC', () => {
    expect(zonedTimeToUtc(MON, '09:00', 'Asia/Karachi').toISOString()).toBe('2026-12-07T04:00:00.000Z');
    expect(zonedTimeToUtc(MON, '09:00', 'UTC').toISOString()).toBe('2026-12-07T09:00:00.000Z');
  });

  test('handles daylight saving time', () => {
    expect(zonedTimeToUtc('2026-07-01', '09:00', 'America/New_York').toISOString()).toBe('2026-07-01T13:00:00.000Z');
    expect(zonedTimeToUtc('2026-01-15', '09:00', 'America/New_York').toISOString()).toBe('2026-01-15T14:00:00.000Z');
  });

  test('localDate reads the calendar day in the business timezone', () => {
    expect(localDate(new Date('2026-12-06T20:00:00Z'), 'Asia/Karachi')).toBe('2026-12-07');
    expect(localDate(new Date('2026-12-06T20:00:00Z'), 'UTC')).toBe('2026-12-06');
  });
});

describe('computeSlots', () => {
  const hours = { mon: [['09:00', '11:00']] };
  const base = { hours, timeZone: 'Asia/Karachi', date: MON, durationMinutes: 60, now: longAgo };

  test('steps through opening hours so the whole service fits before closing', () => {
    expect(iso(computeSlots(base))).toEqual(['2026-12-07T04:00:00.000Z', '2026-12-07T04:30:00.000Z', '2026-12-07T05:00:00.000Z']);
  });

  test('closed day has no slots', () => {
    expect(computeSlots({ ...base, date: '2026-12-08' })).toEqual([]);
  });

  test('removes every start that would overlap a booked appointment', () => {
    const booked = [{ start: new Date('2026-12-07T04:30:00Z'), minutes: 30 }]; // 09:30–10:00 local
    expect(iso(computeSlots({ ...base, booked }))).toEqual(['2026-12-07T05:00:00.000Z']);
  });

  test('never offers a time that has already passed', () => {
    const now = new Date('2026-12-07T04:15:00Z');
    expect(iso(computeSlots({ ...base, now }))).toEqual(['2026-12-07T04:30:00.000Z', '2026-12-07T05:00:00.000Z']);
  });

  test('respects split hours such as a lunch break', () => {
    const split = { mon: [['09:00', '10:00'], ['14:00', '15:00']] };
    expect(iso(computeSlots({ ...base, hours: split }))).toEqual(['2026-12-07T04:00:00.000Z', '2026-12-07T09:00:00.000Z']);
  });
});
