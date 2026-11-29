import { computeSlots, zonedTimeToUtc, localDate, formatTime, formatDay, isDateStr, dayWindow } from '../../src/utils/slots.js';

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

describe('computeSlots edge cases', () => {
  const base = { timeZone: 'UTC', date: MON, now: longAgo };

  test('a service longer than the opening window gets no slots', () => {
    expect(computeSlots({ ...base, hours: { mon: [['09:00', '09:30']] }, durationMinutes: 45 })).toEqual([]);
  });

  test('custom step size', () => {
    const slots = computeSlots({ ...base, hours: { mon: [['09:00', '10:00']] }, durationMinutes: 15, step: 15 });
    expect(iso(slots)).toEqual(['2026-12-07T09:00:00.000Z', '2026-12-07T09:15:00.000Z', '2026-12-07T09:30:00.000Z', '2026-12-07T09:45:00.000Z']);
  });

  test('several bookings, and a booking that ends exactly at a slot start does not block it', () => {
    const booked = [
      { start: new Date('2026-12-07T09:00:00Z'), minutes: 30 },
      { start: new Date('2026-12-07T10:30:00Z'), minutes: 30 },
    ];
    const slots = computeSlots({ ...base, hours: { mon: [['09:00', '11:30']] }, durationMinutes: 30, booked });
    expect(iso(slots)).toEqual(['2026-12-07T09:30:00.000Z', '2026-12-07T10:00:00.000Z', '2026-12-07T11:00:00.000Z']);
  });

  test('missing or empty hours mean closed', () => {
    expect(computeSlots({ ...base, hours: undefined, durationMinutes: 30 })).toEqual([]);
    expect(computeSlots({ ...base, hours: { mon: [] }, durationMinutes: 30 })).toEqual([]);
  });
});

describe('formatting and validation helpers', () => {
  const t = new Date('2026-12-07T04:30:00Z');

  test('formatTime and formatDay use the business timezone', () => {
    expect(formatTime(t, 'Asia/Karachi')).toBe('9:30 AM');
    expect(formatDay(t, 'Asia/Karachi')).toBe('Monday, December 7');
    expect(formatTime(t, 'UTC')).toBe('4:30 AM');
  });

  test('isDateStr accepts only real YYYY-MM-DD dates', () => {
    expect(isDateStr('2026-12-07')).toBe(true);
    expect(isDateStr('2026-13-01')).toBe(false);
    expect(isDateStr('07/12/2026')).toBe(false);
    expect(isDateStr(20261207)).toBe(false);
  });

  test('dayWindow covers the whole local day with a day of margin on each side', () => {
    const { from, to } = dayWindow(MON, 'Asia/Karachi');
    expect(from.toISOString()).toBe('2026-12-05T19:00:00.000Z');
    expect(to.toISOString()).toBe('2026-12-08T19:00:00.000Z');
  });
});
