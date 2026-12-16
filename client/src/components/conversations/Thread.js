'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useAction } from '@/lib/useAction';
import { timeAgo } from '@/lib/format';
import { leadLabel } from '@/lib/leads';
import { can } from '@/lib/roles';
import { useBusiness } from '@/store/hooks';
import {
  useDeleteConversationMutation, useGetConversationQuery, useReplyToConversationMutation, useUpdateConversationMutation,
} from '@/store/slateApi';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/Card';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { PageLoader } from '@/components/ui/Spinner';

function Message({ m }) {
  const mine = m.sender !== 'visitor'; // assistant and staff on the right, as in the mockup
  const author = m.sender === 'visitor' ? 'Visitor' : m.sender === 'staff' ? m.staff?.full_name || 'Team' : 'Assistant';
  return (
    <li className={`max-w-[85%] ${mine ? 'ml-auto' : ''}`}>
      <p className={`mb-1 text-xs text-muted ${mine ? 'text-right' : ''}`}>{author}, {timeAgo(m.created_at)}</p>
      {m.attachment_url && (
        <a href={m.attachment_url} target="_blank" rel="noreferrer" className="mb-2 block w-fit">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={m.attachment_url} alt="Photo from the visitor" className="max-h-64 max-w-full rounded-2xl" />
        </a>
      )}
      <p className={`w-fit rounded-2xl px-4 py-3 text-sm break-words whitespace-pre-wrap ${mine ? 'ml-auto' : ''} ${m.sender === 'visitor' ? 'bg-white shadow-card' : m.sender === 'staff' ? 'bg-brand text-white' : 'bg-ink text-white'}`}>{m.content}</p>
    </li>
  );
}

// Mount with key={id}. Polls, so visitor messages appear while the thread is open.
export function Thread({ id, onClose }) {
  const { business, role } = useBusiness();
  const target = { bid: business.id, id };
  const { currentData: c, error, refetch } = useGetConversationQuery(target, { pollingInterval: 4000, skipPollingIfUnfocused: true });
  const [update] = useUpdateConversationMutation();
  const [reply] = useReplyToConversationMutation();
  const [remove] = useDeleteConversationMutation();
  const [runReply, sending] = useAction();
  const [run, busy] = useAction();
  const [text, setText] = useState('');
  const [notes, setNotes] = useState(null); // null = notes closed
  const [deleting, setDeleting] = useState(false);
  const log = useRef(null);
  const count = c?.messages.length;

  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [count]);

  if (error && !c) return <div className="space-y-4 p-6"><ErrorState error={error} onRetry={refetch} /><Button variant="outline" size="sm" onClick={onClose}>Back</Button></div>;
  if (!c) return <PageLoader />;

  async function send(e) {
    e.preventDefault();
    const content = text.trim();
    if (content && (await runReply(() => reply({ ...target, body: { content } }).unwrap()))) setText('');
  }

  const resolved = c.status === 'resolved';

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
        <div className="min-w-0">
          <button type="button" onClick={onClose} className="text-xs font-medium text-brand md:hidden">Back to list</button>
          <h2 className="truncate font-semibold">{c.visitor_name || 'Website visitor'}</h2>
          <p className="text-xs text-muted">{[c.visitor_contact, `${c.channel === 'voice' ? 'Call' : 'Chat'} started ${timeAgo(c.started_at)}`].filter(Boolean).join(' · ')}</p>
          {c.lead && <Link href="/dashboard/leads" className="text-xs font-medium text-brand">Lead: {leadLabel(c.lead.status)}</Link>}
        </div>
        <div className="flex flex-wrap gap-1">
          <Button variant="ghost" size="sm" aria-expanded={notes !== null} onClick={() => setNotes(notes === null ? c.notes ?? '' : null)}>{c.notes ? 'Notes (1)' : 'Add note'}</Button>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => run(() => update({ ...target, body: { status: resolved ? 'open' : 'resolved' } }).unwrap(), resolved ? 'Conversation reopened' : 'Marked as resolved')}>{resolved ? 'Reopen' : 'Resolve'}</Button>
          {can(role, 'records.delete') && <Button variant="ghost" size="sm" onClick={() => setDeleting(true)}>Delete</Button>}
        </div>
      </div>

      {notes !== null && (
        <form
          className="border-b border-line bg-warn-soft px-5 py-4"
          onSubmit={async (e) => { e.preventDefault(); if (await run(() => update({ ...target, body: { notes: notes.trim() || null } }).unwrap(), 'Note saved')) setNotes(null); }}
        >
          <label className="text-xs font-medium">Internal note, only your team sees this
            <textarea rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm font-normal" />
          </label>
          <Button type="submit" variant="dark" size="sm" loading={busy} className="mt-2">Save note</Button>
        </form>
      )}

      <ol ref={log} aria-label="Messages" className="min-h-60 flex-1 space-y-4 overflow-y-auto p-5">
        {c.messages.map((m) => <Message key={m.id} m={m} />)}
      </ol>

      {c.channel === 'voice' ? (
        <p className="border-t border-line p-4 text-center text-sm text-muted">This was a phone call, so you can&apos;t reply here.{c.visitor_contact && ` Call back on ${c.visitor_contact}.`}</p>
      ) : (
        <form onSubmit={send} className="flex items-end gap-2 border-t border-line p-4">
          <textarea
            aria-label="Reply" rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Reply as your team"
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!sending) e.currentTarget.form.requestSubmit(); } }}
            className="min-w-0 flex-1 resize-none rounded-xl border border-line bg-white px-4 py-2.5 text-sm"
          />
          <Button type="submit" variant="dark" loading={sending} disabled={!text.trim()}>Send</Button>
        </form>
      )}

      <ConfirmModal open={deleting} onClose={() => setDeleting(false)} title="Delete this conversation?" onConfirm={async () => { await remove(target).unwrap(); onClose(); }}>
        All its messages are deleted. The lead is kept. This can&apos;t be undone.
      </ConfirmModal>
    </>
  );
}
