'use client';

import { Suspense, useDeferredValue, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { timeAgo } from '@/lib/format';
import { addDays } from '@/lib/dates';
import { useBusiness } from '@/store/hooks';
import { useListConversationsQuery } from '@/store/slateApi';
import { Thread } from '@/components/conversations/Thread';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState } from '@/components/ui/Card';
import { PageLoader } from '@/components/ui/Spinner';

const PAGE = 30;
const NO_FILTERS = { search: '', channel: '', status: '', from: '', to: '' };
const field = 'h-9 min-w-0 rounded-lg border border-line bg-white px-2 text-sm';

function Inbox() {
  const { business } = useBusiness();
  const router = useRouter();
  const selectedId = useSearchParams().get('id');
  const [filters, setFilters] = useState(NO_FILTERS);
  const [page, setPage] = useState(0);
  const deferred = useDeferredValue(filters);
  const query = {
    ...deferred,
    search: deferred.search.trim(),
    to: deferred.to && addDays(deferred.to, 1), // the API's "to" is exclusive
    limit: PAGE,
    offset: page * PAGE,
  };
  const { data, error, refetch } = useListConversationsQuery({ bid: business.id, filters: query }, { pollingInterval: 10000, skipPollingIfUnfocused: true });
  const set = (name) => (e) => { setFilters((f) => ({ ...f, [name]: e.target.value })); setPage(0); };
  const open = (id) => router.replace(id ? `/dashboard/conversations?id=${id}` : '/dashboard/conversations', { scroll: false });
  const filtered = Object.values(filters).some(Boolean);

  return (
    <div className="flex flex-col md:h-dvh">
      <PageHeader title="Conversations" subtitle={data && `${data.total} ${filtered ? 'found' : 'in total'}`} />
      <div className="min-h-0 flex-1 md:flex">
        <section aria-label="Conversation list" className={`${selectedId ? 'hidden md:flex' : 'flex'} flex-col border-line bg-panel md:w-80 md:shrink-0 md:border-r`}>
          <div className="space-y-2 p-4">
            <input type="search" aria-label="Search conversations" placeholder="Search conversations" maxLength={100} value={filters.search} onChange={set('search')} className={`${field} w-full`} />
            <div className="grid grid-cols-2 gap-2">
              <select aria-label="Channel" value={filters.channel} onChange={set('channel')} className={field}><option value="">All channels</option><option value="chat">Chat</option><option value="voice">Voice</option></select>
              <select aria-label="Status" value={filters.status} onChange={set('status')} className={field}><option value="">Any status</option><option value="open">Open</option><option value="resolved">Resolved</option></select>
              <label className="text-xs text-muted">From<input type="date" max={filters.to} value={filters.from} onChange={set('from')} className={`${field} w-full text-ink`} /></label>
              <label className="text-xs text-muted">To<input type="date" min={filters.from} value={filters.to} onChange={set('to')} className={`${field} w-full text-ink`} /></label>
            </div>
            {filtered && <button type="button" onClick={() => { setFilters(NO_FILTERS); setPage(0); }} className="text-xs font-medium text-brand">Clear filters</button>}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {error && <div className="p-4"><ErrorState error={error} onRetry={refetch} /></div>}
            {!data && !error && <PageLoader />}
            {data?.items.length === 0 && <EmptyState title={filtered ? 'Nothing matches' : 'No conversations yet'}>{!filtered && 'They appear here when visitors use your chat widget.'}</EmptyState>}
            <ul>
              {data?.items.map((c) => (
                <li key={c.id}>
                  <button type="button" aria-current={c.id === selectedId} onClick={() => open(c.id)} className={`w-full border-b border-line px-4 py-3.5 text-left text-sm ${c.id === selectedId ? 'bg-white' : 'hover:bg-white/50'}`}>
                    <span className="flex justify-between gap-3">
                      <span className="truncate font-semibold">{c.visitor_name || c.visitor_contact || 'Website visitor'}</span>
                      <span className="shrink-0 text-xs text-muted">{timeAgo(c.last_message_at)}</span>
                    </span>
                    <span className="mt-1 flex items-center gap-2 text-muted">
                      <Badge tone={c.channel === 'voice' ? 'good' : 'neutral'}>{c.channel === 'voice' ? 'Voice' : 'Chat'}</Badge>
                      <span className="truncate">{c.last_message?.content ?? c.last_message ?? ''}</span>
                    </span>
                    {c.status === 'resolved' && <span className="mt-1 block text-xs text-muted">Resolved</span>}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          {data?.total > PAGE && (
            <div className="flex items-center justify-between border-t border-line p-3 text-xs text-muted">
              <Button variant="ghost" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</Button>
              {page + 1} of {Math.ceil(data.total / PAGE)}
              <Button variant="ghost" size="sm" disabled={(page + 1) * PAGE >= data.total} onClick={() => setPage(page + 1)}>Older</Button>
            </div>
          )}
        </section>
        <div className={`${selectedId ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col`}>
          {selectedId ? <Thread key={selectedId} id={selectedId} onClose={() => open(null)} /> : <p className="m-auto text-sm text-muted">Choose a conversation to read it</p>}
        </div>
      </div>
    </div>
  );
}

export default function ConversationsPage() {
  return <Suspense fallback={<PageLoader />}><Inbox /></Suspense>;
}
