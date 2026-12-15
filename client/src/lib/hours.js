// Same shape as the API: { mon: [["09:00","18:00"]], ... }. A missing day is closed.
export const DAYS = [
  ['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'],
  ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday'],
];

export const DEFAULT_HOURS = Object.fromEntries(DAYS.slice(0, 5).map(([d]) => [d, [['09:00', '18:00']]]));

export function hoursError(hours) {
  for (const [day, name] of DAYS) {
    const ranges = hours[day] ?? [];
    if (ranges.some(([open, close]) => !open || !close || open >= close)) return `${name}: closing time must be after opening time`;
    const sorted = [...ranges].sort();
    if (sorted.some(([open], i) => i > 0 && open < sorted[i - 1][1])) return `${name}: the opening times overlap`;
  }
  return '';
}

// "example.com" → "https://example.com"
export const fullUrl = (text) => {
  const t = text.trim();
  return !t || /^https?:\/\//i.test(t) ? t : `https://${t}`;
};
