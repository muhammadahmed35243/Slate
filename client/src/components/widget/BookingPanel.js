'use client';

import { useEffect, useState } from 'react';
import { addDays, dayKey } from '@/lib/dates';
import { publicApi } from '@/lib/publicApi';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Field';

// Books without the AI, so appointments still work if OpenAI is down (NFR-6).
export function BookingPanel({ widgetKey, config, chat, onDone }) {
  const today = dayKey(Date.now(), config.business.timezone);
  const [serviceId, setServiceId] = useState(config.services.length === 1 ? config.services[0].id : '');
  const [date, setDate] = useState(today);
  const [slots, setSlots] = useState(null);
  const [slot, setSlot] = useState('');
  const [reload, setReload] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [booked, setBooked] = useState(null);

  useEffect(() => {
    setSlot('');
    setSlots(null);
    if (!serviceId || !date) return undefined;
    let stale = false;
    publicApi(widgetKey, `/slots?${new URLSearchParams({ serviceId, date })}`)
      .then((data) => { if (!stale) setSlots(data.slots); })
      .catch((err) => { if (!stale) { setSlots([]); setError(err.message); } });
    return () => { stale = true; };
  }, [widgetKey, serviceId, date, reload]);

  async function book(e) {
    e.preventDefault();
    const { name, contact } = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError('');
    try {
      setBooked(await publicApi(widgetKey, '/appointments', {
        token: chat?.token,
        body: { service_id: serviceId, start: slot, name, contact, ...(chat && { conversation_id: chat.id }) },
      }));
    } catch (err) {
      setError(err.message);
      if (err.status === 409) setReload((n) => n + 1); // taken: show what is free now
    } finally {
      setBusy(false);
    }
  }

  if (booked) {
    return (
      <div role="status" className="m-auto p-6 text-center">
        <p className="font-display text-lg font-semibold">You&apos;re booked</p>
        <p className="mt-2 text-sm">{booked.service.name}</p>
        <p className="text-sm text-muted">{booked.when}</p>
        <Button variant="dark" size="sm" className="mt-5" onClick={onDone}>Back to chat</Button>
      </div>
    );
  }

  return (
    <form onSubmit={book} className="flex-1 space-y-4 overflow-y-auto p-4">
      <Select label="Service" required value={serviceId} onChange={(e) => { setError(''); setServiceId(e.target.value); }}>
        <option value="">Choose a service</option>
        {config.services.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.duration_minutes} min)</option>)}
      </Select>
      <Input label="Date" type="date" required min={today} max={addDays(today, 60)} value={date} onChange={(e) => { setError(''); setDate(e.target.value); }} />
      {serviceId && date && (
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Free times</legend>
          {!slots && <p className="text-sm text-muted">Checking times…</p>}
          {slots?.length === 0 && !error && <p className="text-sm text-muted">No free times on this day. Try another date.</p>}
          <div className="flex max-h-32 flex-wrap gap-2 overflow-y-auto p-0.5">
            {slots?.map((s) => (
              <button key={s.start} type="button" aria-pressed={slot === s.start} onClick={() => setSlot(s.start)} className={`rounded-lg border px-3 py-1.5 text-sm ${slot === s.start ? 'border-ink bg-ink text-white' : 'border-line hover:border-ink'}`}>{s.time}</button>
            ))}
          </div>
        </fieldset>
      )}
      {slot && (
        <>
          <Input label="Your name" name="name" required maxLength={120} autoComplete="name" />
          <Input label="Phone or email" name="contact" required minLength={5} maxLength={120} />
        </>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <Button type="submit" variant="dark" className="w-full" loading={busy} disabled={!slot}>Book appointment</Button>
    </form>
  );
}
