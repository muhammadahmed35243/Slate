'use client';

import { useDeferredValue, useState } from 'react';
import { useAction } from '@/lib/useAction';
import { timeAgo } from '@/lib/format';
import { LEAD_STATUSES, NEXT, leadLabel } from '@/lib/leads';
import { useBusiness, useToast } from '@/store/hooks';
import { useListLeadsQuery, useUpdateLeadMutation } from '@/store/slateApi';
import { PageHeader } from '@/components/layout/PageHeader';
import { LeadModal } from '@/components/leads/LeadModal';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/Card';
import { Input } from '@/components/ui/Field';
import { PageLoader } from '@/components/ui/Spinner';

export default function LeadsPage() {
  const { business } = useBusiness();
  const bid = business.id;
  const toast = useToast();
  const [run] = useAction();
  const [update] = useUpdateLeadMutation();
  const [search, setSearch] = useState('');
  const term = useDeferredValue(search.trim());
  const [openId, setOpenId] = useState(null);
  const [dragged, setDragged] = useState(null);
  const { data: leads, error, refetch } = useListLeadsQuery({ bid, filters: { search: term, limit: 500 } });

  function drop(status) {
    const lead = dragged;
    setDragged(null);
    if (!lead || lead.status === status) return;
    if (!NEXT[lead.status].includes(status)) {
      toast.error(`A ${leadLabel(lead.status).toLowerCase()} lead can't be moved to ${leadLabel(status)}`);
      return;
    }
    run(() => update({ bid, id: lead.id, body: { status } }).unwrap(), `Moved to ${leadLabel(status)}`);
  }

  return (
    <>
      <PageHeader title="Leads" subtitle={leads && `${leads.length} ${leads.length === 1 ? 'lead' : 'leads'}`}>
        <Button href="/dashboard/appointments" variant="outline">View appointments</Button>
        <Button onClick={() => setOpenId('new')}>Add lead</Button>
      </PageHeader>
      <div className="space-y-5 p-5 md:p-8">
        <Input type="search" aria-label="Search leads" placeholder="Search by name or contact" maxLength={100} value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-sm" />
        {error && <ErrorState error={error} onRetry={refetch} />}
        {!leads && !error && <PageLoader />}
        {leads && (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {LEAD_STATUSES.map(([status, label]) => {
              const column = leads.filter((l) => l.status === status);
              const target = dragged && NEXT[dragged.status].includes(status);
              return (
                <section
                  key={status} aria-label={label}
                  onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); drop(status); }}
                  className={`min-h-40 rounded-2xl p-2 ${target ? 'bg-brand-soft outline-2 outline-dashed outline-brand' : ''}`}
                >
                  <h2 className="mb-3 flex items-center justify-between px-1 text-sm font-semibold">
                    {label} <span className="rounded-full bg-panel px-2.5 py-0.5 text-xs text-muted">{column.length}</span>
                  </h2>
                  <ul className="space-y-3">
                    {column.map((l) => (
                      <li key={l.id}>
                        <button
                          type="button" draggable={NEXT[l.status].length > 0} onClick={() => setOpenId(l.id)}
                          onDragStart={(e) => { e.dataTransfer.setData('text/plain', l.id); e.dataTransfer.effectAllowed = 'move'; setDragged(l); }}
                          onDragEnd={() => setDragged(null)}
                          className="w-full rounded-xl border border-line/60 bg-white p-3.5 text-left text-sm shadow-card hover:border-bar"
                        >
                          <span className="block font-semibold break-words">{l.name || 'No name'}</span>
                          <span className="block text-xs break-words text-muted">{[l.service?.name, timeAgo(l.created_at)].filter(Boolean).join(', ')}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </div>
      <LeadModal leadId={openId} onClose={() => setOpenId(null)} />
    </>
  );
}
