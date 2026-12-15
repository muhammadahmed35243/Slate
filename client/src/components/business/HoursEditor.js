import { DAYS } from '@/lib/hours';

const MAX_RANGES = 4; // same as the API

export function HoursEditor({ value, onChange }) {
  const setDay = (day, ranges) => onChange({ ...value, [day]: ranges });

  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">Opening hours</legend>
      <div className="divide-y divide-line rounded-xl border border-line bg-white px-4">
        {DAYS.map(([day, name]) => {
          const ranges = value[day] ?? [];
          const setTime = (i, end, time) => setDay(day, ranges.map((r, j) => (j === i ? r.with(end, time) : r)));
          return (
            <div key={day} className="flex flex-wrap items-start gap-x-4 gap-y-2 py-2.5 text-sm">
              <label className="flex h-9 w-32 items-center gap-2 font-medium">
                <input type="checkbox" className="size-4 accent-brand" checked={ranges.length > 0} onChange={(e) => setDay(day, e.target.checked ? [['09:00', '18:00']] : [])} />
                {name}
              </label>
              {ranges.length === 0 && <span className="flex h-9 items-center text-muted">Closed</span>}
              <div className="space-y-2">
                {ranges.map(([open, close], i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2">
                    <input type="time" aria-label={`${name} opens`} value={open} onChange={(e) => setTime(i, 0, e.target.value)} className="h-9 rounded-lg border border-line px-2" />
                    <span className="text-muted">to</span>
                    <input type="time" aria-label={`${name} closes`} value={close} onChange={(e) => setTime(i, 1, e.target.value)} className="h-9 rounded-lg border border-line px-2" />
                    {i > 0 && <button type="button" onClick={() => setDay(day, ranges.filter((_, j) => j !== i))} className="text-xs font-medium text-muted hover:text-ink">Remove</button>}
                    {i === ranges.length - 1 && ranges.length < MAX_RANGES && (
                      <button type="button" onClick={() => setDay(day, [...ranges, ['', '']])} className="text-xs font-medium text-brand">Add a break</button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

// Booking times are calculated in this timezone.
export function TimezoneSelect({ value, onChange }) {
  const zones = Intl.supportedValuesOf('timeZone');
  return (
    <label className="block text-sm font-medium">
      Timezone
      <select value={value} onChange={(e) => onChange(e.target.value)} className="mt-2 h-11 w-full rounded-xl border border-line bg-white px-4 font-normal shadow-card">
        {!zones.includes(value) && <option>{value}</option>}
        {zones.map((z) => <option key={z}>{z}</option>)}
      </select>
    </label>
  );
}
