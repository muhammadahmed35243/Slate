'use client';

import Link from 'next/link';
import { useBusiness } from '@/store/hooks';
import { PageHeader } from '@/components/layout/PageHeader';
import { RoleGate } from '@/components/layout/RoleGate';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, ErrorState } from '@/components/ui/Card';
import { PageLoader } from '@/components/ui/Spinner';
import { formatDateTime, timeAgo } from '@/lib/format';
import { useGetOverviewQuery } from '@/store/slateApi';

const seconds = (ms) => (ms == null ? 'No data' : `${(ms / 1000).toFixed(1)}s`);

// For response time a drop is the good direction.
function Change({ stat, lowerIsBetter }) {
  const { current, previous, change_pct: pct } = stat;
  if (current == null || previous == null || pct === null) {
    return <p className="mt-1 text-xs text-muted">No data last week to compare</p>;
  }
  if (pct === 0) return <p className="mt-1 text-xs text-muted">Flat vs last week</p>;
  const good = lowerIsBetter ? pct < 0 : pct > 0;
  const words = lowerIsBetter
    ? `${Math.abs(pct)}% ${pct < 0 ? 'faster' : 'slower'} than last week`
    : `${pct > 0 ? 'Up' : 'Down'} ${Math.abs(pct)}% from last week`;
  return <p className={`mt-1 text-xs font-medium ${good ? 'text-brand' : 'text-danger'}`}>{words}</p>;
}

function Stat({ label, value, ...change }) {
  return (
    <div className="bg-white p-5">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-2 font-display text-2xl font-semibold">{value}</p>
      <Change {...change} />
    </div>
  );
}

// Single-series bars; the busiest day is highlighted, as in the mockup.
function ConversationsChart({ chart }) {
  const max = Math.max(...chart.map((d) => d.conversations));
  if (max === 0) return <EmptyState title="No conversations this week">They will show up here as visitors use your widget.</EmptyState>;
  return (
    <ol className="flex h-56 items-end gap-2">
      {chart.map((d) => {
        const date = new Date(`${d.date}T00:00:00Z`);
        const fmt = (o) => date.toLocaleDateString('en-US', { timeZone: 'UTC', ...o });
        return (
          <li key={d.date} className="flex h-full flex-1 flex-col justify-end text-center text-xs text-muted">
            <span className="sr-only">{fmt({ weekday: 'long', month: 'short', day: 'numeric' })}: </span>
            <span className="mb-1 font-medium text-ink">{d.conversations}</span>
            <span
              aria-hidden="true"
              className={`rounded-t-md ${d.conversations === max ? 'bg-brand' : 'bg-bar'}`}
              style={{ height: `${Math.max(1, (d.conversations / max) * 78)}%` }}
            />
            <span aria-hidden="true" className="mt-2">{fmt({ weekday: 'short' })}</span>
          </li>
        );
      })}
    </ol>
  );
}

export default function OverviewPage() {
  const { business } = useBusiness();
  const { currentData: data, error, refetch } = useGetOverviewQuery({ bid: business.id });

  return (
    <>
      <PageHeader title="Overview" subtitle={`This week at ${business.name}`}>
        <RoleGate action="assistants.edit"><Button href="/dashboard/assistants">Assistants</Button></RoleGate>
      </PageHeader>
      <div className="space-y-5 p-5 md:p-8">
        {error && <ErrorState error={error} onRetry={refetch} />}
        {!data && !error && <PageLoader />}
        {data && (
          <>
            <div className="grid gap-px overflow-hidden rounded-2xl border border-line bg-line shadow-card sm:grid-cols-2 xl:grid-cols-4">
              <Stat label="Conversations" value={data.stats.conversations.current} stat={data.stats.conversations} />
              <Stat label="New leads" value={data.stats.leads.current} stat={data.stats.leads} />
              <Stat label="Appointments booked" value={data.stats.appointments_booked.current} stat={data.stats.appointments_booked} />
              <Stat label="Average response time" value={seconds(data.stats.avg_response_ms.current)} stat={data.stats.avg_response_ms} lowerIsBetter />
            </div>

            <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
              <div className="space-y-5">
                <Card title="Conversations over time"><ConversationsChart chart={data.chart} /></Card>
                <Card title="Upcoming appointments" action={<Link href="/dashboard/appointments" className="text-sm font-medium text-brand">View all</Link>}>
                  {data.upcoming_appointments.length === 0 && <p className="text-sm text-muted">Nothing booked yet.</p>}
                  <ul className="divide-y divide-line">
                    {data.upcoming_appointments.map((a) => (
                      <li key={a.id} className="flex items-center justify-between gap-4 py-3 text-sm">
                        <div>
                          <p className="font-semibold">{a.lead?.name || 'No name'}</p>
                          <p className="text-xs text-muted">{a.service?.name || 'Service removed'}</p>
                        </div>
                        <time dateTime={a.scheduled_at} className="text-muted">{formatDateTime(a.scheduled_at, data.period.timezone)}</time>
                      </li>
                    ))}
                  </ul>
                </Card>
              </div>
              <Card title="Recent activity">
                {data.recent_activity.length === 0 && <p className="text-sm text-muted">No activity yet.</p>}
                <ul className="divide-y divide-line">
                  {data.recent_activity.map((a) => (
                    <li key={a.id ?? a.created_at} className="flex justify-between gap-4 py-3 text-sm">
                      <p>{a.summary}</p>
                      <time dateTime={a.created_at} className="shrink-0 text-xs text-muted">{timeAgo(a.created_at)}</time>
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
          </>
        )}
      </div>
    </>
  );
}
