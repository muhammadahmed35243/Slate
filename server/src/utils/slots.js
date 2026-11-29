// Slot engine: pure functions, no database, no dependencies.
// Opening hours + service length − booked appointments → free start times.
// All times are worked out in the business's own timezone (businesses.timezone),
// so "9:00" means 9:00 at the clinic, wherever the server runs.

export const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
export const SLOT_STEP_MINUTES = 30;

// Milliseconds the zone is ahead of UTC at the given instant.
function tzOffsetMs(date, timeZone) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(date)
      .map(({ type, value }) => [type, value]),
  );
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - date.getTime();
}

// "2026-12-01" + "09:30" in Asia/Karachi → the UTC instant of that wall-clock time.
export function zonedTimeToUtc(dateStr, hhmm, timeZone = 'UTC') {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [h, min] = hhmm.split(':').map(Number);
  const wall = Date.UTC(y, m - 1, d, h, min);
  let ts = wall - tzOffsetMs(new Date(wall), timeZone);
  ts = wall - tzOffsetMs(new Date(ts), timeZone); // second pass settles DST edges
  return new Date(ts);
}

// The calendar date ("YYYY-MM-DD") of an instant, as seen in the business's timezone.
export const localDate = (date, timeZone = 'UTC') =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);

// "9:30 AM"
export const formatTime = (date, timeZone = 'UTC') =>
  new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(date);

// "Monday, December 7"
export const formatDay = (date, timeZone = 'UTC') =>
  new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long', month: 'long', day: 'numeric' }).format(date);

export const isDateStr = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

// UTC window that safely contains every appointment touching this local day
// (one day either side covers any timezone). Use it to query booked appointments.
export function dayWindow(dateStr, timeZone = 'UTC') {
  const midnight = zonedTimeToUtc(dateStr, '00:00', timeZone).getTime();
  return { from: new Date(midnight - 86_400_000), to: new Date(midnight + 2 * 86_400_000) };
}

// Free start times for one service on one local day.
//   hours:  { mon: [["09:00","13:00"],["14:00","18:00"]], ... }  (missing day = closed)
//   booked: [{ start: Date, minutes: number }]  (other scheduled appointments)
// A slot is offered only if the whole service fits before closing, it does not
// overlap any booked appointment, and it is still in the future.
export function computeSlots({ hours = {}, timeZone = 'UTC', date, durationMinutes, booked = [], now = new Date(), step = SLOT_STEP_MINUTES }) {
  const [y, m, d] = date.split('-').map(Number);
  const ranges = hours?.[DAY_KEYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]] ?? [];
  const durMs = durationMinutes * 60_000;
  const busy = booked.map((b) => [b.start.getTime(), b.start.getTime() + b.minutes * 60_000]);
  const slots = [];

  for (const [open, close] of ranges) {
    const end = zonedTimeToUtc(date, close, timeZone).getTime();
    for (let t = zonedTimeToUtc(date, open, timeZone).getTime(); t + durMs <= end; t += step * 60_000) {
      if (t <= now.getTime()) continue;
      if (busy.some(([bs, be]) => t < be && bs < t + durMs)) continue;
      slots.push(new Date(t));
    }
  }
  return slots;
}
