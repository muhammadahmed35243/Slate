import { pctChange, dayKey } from '../../src/services/overview.service.js';

test('pctChange', () => {
  expect(pctChange(15, 10)).toBe(50);
  expect(pctChange(5, 10)).toBe(-50);
  expect(pctChange(0, 0)).toBe(0);
  expect(pctChange(3, 0)).toBeNull();
});

test('dayKey uses business timezone', () => {
  // 20:00 UTC on Nov 27 is already Nov 28 in Pakistan (UTC+5)
  expect(dayKey('2026-11-27T20:00:00Z', 'Asia/Karachi')).toBe('2026-11-28');
  expect(dayKey('2026-11-27T20:00:00Z', 'UTC')).toBe('2026-11-27');
});
