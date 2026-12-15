'use client';

import { useState } from 'react';
import { useAction } from '@/lib/useAction';
import { addDays, dayKey } from '@/lib/dates';
import { useBusiness } from '@/store/hooks';
import {
  useCreateAppointmentMutation, useListLeadsQuery, useListServicesQuery, useListSlotsQuery, useRescheduleAppointmentMutation,
} from '@/store/slateApi';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';

function BookingForm({ timeZone, appointment, lead, onClose }) {
  const { business } = useBusiness();
  const bid = business.id;
  const today = dayKey(Date.now(), timeZone);
  const { data: services } = useListServicesQuery({ bid });
  const { data: leads } = useListLeadsQuery({ bid, filters: { status: 'new,contacted' } }, { skip: Boolean(appointment || lead) });
  const [serviceId, setServiceId] = useState(appointment?.service?.id ?? lead?.service?.id ?? '');
  const [date, setDate] = useState(today);
  const [leadId, setLeadId] = useState(lead?.id ?? '');
  const [slot, setSlot] = useState('');
  const { currentData, error, isFetching } = useListSlotsQuery({ bid, serviceId, date }, { skip: !serviceId || !date });
  const [create] = useCreateAppointmentMutation();
  const [reschedule] = useRescheduleAppointmentMutation();
  const [run, busy] = useAction();

  async function submit(e) {
    e.preventDefault();
    const body = { service_id: serviceId, scheduled_at: slot };
    const ok = await run(
      () => (appointment
        ? reschedule({ bid, id: appointment.id, body })
        : create({ bid, body: { ...body, ...(leadId && { lead_id: leadId }) } })).unwrap(),
      appointment ? 'Appointment moved' : 'Appointment booked',
    );
    if (ok) onClose();
    else setSlot(''); // someone else may have taken it
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      {!appointment && (lead ? <p className="text-sm">For <strong>{lead.name || 'this lead'}</strong></p> : (
        <Select label="Customer (from your leads)" value={leadId} onChange={(e) => setLeadId(e.target.value)} hint="Booking marks the lead as won.">
          <option value="">No customer linked</option>
          {leads?.map((l) => <option key={l.id} value={l.id}>{[l.name || 'No name', l.contact].filter(Boolean).join(', ')}</option>)}
        </Select>
      ))}
      <Select label="Service" required value={serviceId} onChange={(e) => { setServiceId(e.target.value); setSlot(''); }} hint={services?.length === 0 ? 'Add a service first, under FAQs and services.' : undefined}>
        <option value="">Choose a service</option>
        {services?.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.duration_minutes} min)</option>)}
      </Select>
      <Input label="Date" type="date" required min={today} max={addDays(today, 60)} value={date} onChange={(e) => { setDate(e.target.value); setSlot(''); }} />
      {serviceId && date && (
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Free times</legend>
          {error && <p role="alert" className="text-sm text-danger">{error.message}</p>}
          {!error && isFetching && !currentData && <p className="text-sm text-muted">Checking times…</p>}
          {currentData?.slots.length === 0 && <p className="text-sm text-muted">No free times on this day. Try another date.</p>}
          <div className="flex max-h-44 flex-wrap gap-2 overflow-y-auto p-0.5">
            {currentData?.slots.map((s) => (
              <button key={s.start} type="button" aria-pressed={slot === s.start} onClick={() => setSlot(s.start)} className={`rounded-lg border px-3 py-1.5 text-sm ${slot === s.start ? 'border-ink bg-ink text-white' : 'border-line bg-white hover:border-ink'}`}>{s.time}</button>
            ))}
          </div>
        </fieldset>
      )}
      <Button type="submit" variant="dark" loading={busy} disabled={!slot}>{appointment ? 'Move appointment' : 'Book appointment'}</Button>
    </form>
  );
}

// Pass appointment to move it, or lead to book for that lead.
export function BookingModal({ open, onClose, ...props }) {
  return (
    <Modal open={open} onClose={onClose} title={props.appointment ? 'Move appointment' : 'Book appointment'}>
      <BookingForm {...props} onClose={onClose} />
    </Modal>
  );
}
