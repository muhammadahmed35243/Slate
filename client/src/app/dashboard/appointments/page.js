'use client';

import { useState } from 'react';
import { useAction } from '@/lib/useAction';
import { addDays, dayKey, formatDay, formatTime, startOfWeek } from '@/lib/dates';
import { can } from '@/lib/roles';
import { useBusiness } from '@/store/hooks';
import { useDeleteAppointmentMutation, useGetBusinessQuery, useListAppointmentsQuery, useSetAppointmentStatusMutation } from '@/store/slateApi';
import { BookingModal } from '@/components/appointments/BookingModal';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, ErrorState } from '@/components/ui/Card';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { PageLoader } from '@/components/ui/Spinner';

const TONE = { scheduled: 'good', completed: 'neutral', cancelled: 'bad' };
const LABEL = { scheduled: 'Scheduled', completed: 'Completed', cancelled: 'Cancelled' };
const who = (a) => a.lead?.name || 'No customer linked';

function Schedule({ timeZone }) {
  const { business, role } = useBusiness();
  const bid = business.id;
  const [view, setView] = useState('week');
  const [monday, setMonday] = useState(() => startOfWeek(dayKey(Date.now(), timeZone)));
  const [booking, setBooking] = useState(null); // {} = new, { appointment } = move
  const [asking, setAsking] = useState(null); // { kind: 'cancel' | 'delete', appointment }
  const [run, busy] = useAction();
  const [setStatus] = useSetAppointmentStatusMutation();
  const [deleteAppointment] = useDeleteAppointmentMutation();

  // Ask for a day extra on both sides (UTC vs business time), then keep this week's days.
  const filters = { from: addDays(monday, -1), to: addDays(monday, 8), limit: 500 };
  const { currentData, error, refetch } = useListAppointmentsQuery({ bid, filters });
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const byDay = Object.fromEntries(days.map((d) => [d, []]));
  currentData?.forEach((a) => byDay[dayKey(a.scheduled_at, timeZone)]?.push(a));
  const total = days.reduce((n, d) => n + byDay[d].length, 0);

  return (
    <>
      <PageHeader title="Appointments" subtitle={`Times shown in ${timeZone}`}>
        <Button onClick={() => setBooking({})}>Book appointment</Button>
      </PageHeader>
      <div className="space-y-5 p-5 md:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" aria-label="Previous week" onClick={() => setMonday(addDays(monday, -7))}>←</Button>
            <Button variant="outline" size="sm" onClick={() => setMonday(startOfWeek(dayKey(Date.now(), timeZone)))}>This week</Button>
            <Button variant="outline" size="sm" aria-label="Next week" onClick={() => setMonday(addDays(monday, 7))}>→</Button>
            <p className="ml-2 text-sm font-medium" aria-live="polite">{formatDay(days[0], { month: 'short', day: 'numeric' })} to {formatDay(days[6], { month: 'short', day: 'numeric', year: 'numeric' })}</p>
          </div>
          <div role="group" aria-label="View" className="flex rounded-xl bg-panel p-1">
            {[['week', 'Week'], ['list', 'List']].map(([v, label]) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`rounded-lg px-4 py-1.5 text-sm ${view === v ? 'bg-white font-semibold shadow-card' : 'text-muted'}`}>{label}</button>
            ))}
          </div>
        </div>

        {error && <ErrorState error={error} onRetry={refetch} />}
        {!currentData && !error && <PageLoader />}

        {currentData && view === 'week' && (
          <div className="overflow-x-auto pb-4">
            <ol className="grid min-w-[60rem] grid-cols-7 gap-3">
              {days.map((d) => (
                <li key={d}>
                  <h2 className={`mb-2 text-sm font-medium ${d === dayKey(Date.now(), timeZone) ? 'text-brand' : 'text-muted'}`}>{formatDay(d)}</h2>
                  <div className="min-h-40 space-y-2 rounded-xl bg-panel p-2">
                    {byDay[d].map((a) => (
                      <button
                        key={a.id} type="button" disabled={a.status !== 'scheduled'} onClick={() => setBooking({ appointment: a })}
                        className={`w-full rounded-lg bg-white p-2.5 text-left text-xs shadow-card ${a.status === 'cancelled' ? 'opacity-60' : ''}`}
                      >
                        <span className="block font-semibold">{formatTime(a.scheduled_at, timeZone)}</span>
                        <span className={`block break-words ${a.status === 'cancelled' ? 'line-through' : ''}`}>{who(a)}</span>
                        <span className="block break-words text-muted">{a.service?.name ?? 'Service removed'}</span>
                        {a.status !== 'scheduled' && <span className="text-muted">{LABEL[a.status]}</span>}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}

        {currentData && view === 'list' && total === 0 && <Card><EmptyState title="Nothing booked this week" /></Card>}
        {currentData && view === 'list' && days.filter((d) => byDay[d].length).map((d) => (
          <Card key={d} title={formatDay(d, { weekday: 'long', month: 'long', day: 'numeric' })}>
            <ul className="divide-y divide-line">
              {byDay[d].map((a) => {
                const started = new Date(a.scheduled_at) <= new Date();
                return (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                    <div>
                      <p className="font-semibold">{formatTime(a.scheduled_at, timeZone)}, {who(a)}</p>
                      <p className="text-muted">{[a.service?.name ?? 'Service removed', a.lead?.contact].filter(Boolean).join(' · ')}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <Badge tone={TONE[a.status]}>{LABEL[a.status]}</Badge>
                      {a.status === 'scheduled' && (
                        <>
                          {started && <Button variant="ghost" size="sm" disabled={busy} onClick={() => run(() => setStatus({ bid, id: a.id, action: 'complete' }).unwrap(), 'Marked as completed')}>Complete</Button>}
                          <Button variant="ghost" size="sm" onClick={() => setBooking({ appointment: a })}>Move</Button>
                          <Button variant="ghost" size="sm" onClick={() => setAsking({ kind: 'cancel', appointment: a })}>Cancel</Button>
                        </>
                      )}
                      {can(role, 'records.delete') && <Button variant="ghost" size="sm" onClick={() => setAsking({ kind: 'delete', appointment: a })}>Delete</Button>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        ))}
      </div>

      <BookingModal open={Boolean(booking)} onClose={() => setBooking(null)} timeZone={timeZone} appointment={booking?.appointment} />
      <ConfirmModal
        open={Boolean(asking)} onClose={() => setAsking(null)}
        title={asking?.kind === 'delete' ? 'Delete this appointment?' : 'Cancel this appointment?'}
        confirmLabel={asking?.kind === 'delete' ? 'Delete' : 'Cancel appointment'}
        onConfirm={() => {
          const target = { bid, id: asking.appointment.id };
          return (asking.kind === 'delete' ? deleteAppointment(target) : setStatus({ ...target, action: 'cancel' })).unwrap();
        }}
      >
        {asking?.kind === 'delete' ? "It is removed from your records. This can't be undone." : 'The time becomes free again. Slate does not message the customer, so let them know yourself.'}
      </ConfirmModal>
    </>
  );
}

export default function AppointmentsPage() {
  const { business } = useBusiness();
  const { currentData, error, refetch } = useGetBusinessQuery({ bid: business.id });
  if (error) return <div className="p-8"><ErrorState error={error} onRetry={refetch} /></div>;
  if (!currentData) return <PageLoader />;
  return <Schedule key={business.id} timeZone={currentData.timezone} />;
}
