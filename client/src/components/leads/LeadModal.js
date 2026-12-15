'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useAction } from '@/lib/useAction';
import { formatDateTime, timeAgo } from '@/lib/format';
import { leadLabel, NEXT } from '@/lib/leads';
import { can } from '@/lib/roles';
import { useBusiness } from '@/store/hooks';
import {
  useCreateLeadMutation, useDeleteLeadMutation, useGetBusinessQuery, useGetLeadQuery, useListServicesQuery, useUpdateLeadMutation,
} from '@/store/slateApi';
import { BookingModal } from '@/components/appointments/BookingModal';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/Card';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { Input, Select, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { PageLoader } from '@/components/ui/Spinner';

function LeadForm({ lead, onSaved }) {
  const { business } = useBusiness();
  const bid = business.id;
  const { data: services } = useListServicesQuery({ bid });
  const [create] = useCreateLeadMutation();
  const [update] = useUpdateLeadMutation();
  const [run, busy] = useAction();

  async function submit(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    const body = { name: f.name, contact: f.contact.trim() || null, service_id: f.service_id || null, notes: f.notes.trim() || null };
    if (await run(() => (lead ? update({ bid, id: lead.id, body }) : create({ bid, body })).unwrap(), 'Lead saved')) onSaved();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Input label="Name" name="name" defaultValue={lead?.name ?? ''} required maxLength={120} />
      <Input label="Phone or email" name="contact" defaultValue={lead?.contact ?? ''} minLength={3} maxLength={120} />
      {/* Remount once services load, so the saved choice is selected */}
      <Select key={services ? 'ready' : 'loading'} label="Interested in" name="service_id" defaultValue={lead?.service?.id ?? ''}>
        <option value="">Not sure yet</option>
        {services?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </Select>
      <Textarea label="Notes" name="notes" defaultValue={lead?.notes ?? ''} maxLength={2000} />
      <Button type="submit" variant="dark" loading={busy} disabled={!services}>Save</Button>
    </form>
  );
}

function LeadDetail({ id, onClose }) {
  const { business, role } = useBusiness();
  const bid = business.id;
  const { currentData: lead, error, refetch } = useGetLeadQuery({ bid, id });
  const { data: details } = useGetBusinessQuery({ bid });
  const [update] = useUpdateLeadMutation();
  const [remove] = useDeleteLeadMutation();
  const [run, busy] = useAction();
  const [dialog, setDialog] = useState(null); // 'book' | 'delete'

  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!lead || !details) return <PageLoader />;
  const open = NEXT[lead.status].length > 0;

  return (
    <>
      <div className="mb-5 space-y-3 text-sm">
        <p className="text-muted">{leadLabel(lead.status)}, added {timeAgo(lead.created_at)}</p>
        {open && (
          <div className="flex flex-wrap gap-2">
            {NEXT[lead.status].map((s) => (
              <Button key={s} variant="outline" size="sm" disabled={busy} onClick={() => run(() => update({ bid, id, body: { status: s } }).unwrap(), `Moved to ${leadLabel(s)}`)}>Mark as {leadLabel(s).toLowerCase()}</Button>
            ))}
            <Button size="sm" onClick={() => setDialog('book')}>Book appointment</Button>
          </div>
        )}
        {lead.conversation && <Link href={`/dashboard/conversations?id=${lead.conversation.id}`} className="inline-block font-medium text-brand">Open the {lead.conversation.channel} conversation</Link>}
        {lead.appointments.length > 0 && (
          <ul className="rounded-xl bg-panel px-4 py-3">
            {lead.appointments.map((a) => <li key={a.id}>{formatDateTime(a.scheduled_at, details.timezone)}, {a.service?.name ?? 'service removed'} ({a.status})</li>)}
          </ul>
        )}
      </div>
      <LeadForm key={lead.id} lead={lead} onSaved={onClose} />
      {can(role, 'records.delete') && <Button variant="ghost" size="sm" className="mt-4 text-danger" onClick={() => setDialog('delete')}>Delete lead</Button>}
      <BookingModal open={dialog === 'book'} onClose={() => setDialog(null)} timeZone={details.timezone} lead={lead} />
      <ConfirmModal open={dialog === 'delete'} onClose={() => setDialog(null)} title="Delete this lead?" onConfirm={async () => { onClose(); await remove({ bid, id }).unwrap(); }}>
        Their appointments are kept. This can&apos;t be undone.
      </ConfirmModal>
    </>
  );
}

// leadId: null = closed, 'new' = add one, otherwise show that lead.
export function LeadModal({ leadId, onClose }) {
  return (
    <Modal open={Boolean(leadId)} onClose={onClose} title={leadId === 'new' ? 'Add lead' : 'Lead'}>
      {leadId === 'new' ? <LeadForm onSaved={onClose} /> : <LeadDetail id={leadId} onClose={onClose} />}
    </Modal>
  );
}
