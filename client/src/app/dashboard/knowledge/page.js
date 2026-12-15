'use client';

import { useDeferredValue, useState } from 'react';
import { useBusiness } from '@/store/hooks';
import { can } from '@/lib/roles';
import { formatPrice } from '@/lib/format';
import { PageHeader } from '@/components/layout/PageHeader';
import { NoAccess } from '@/components/layout/RoleGate';
import { FaqModal, ServiceModal } from '@/components/knowledge/KnowledgeForms';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, ErrorState } from '@/components/ui/Card';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { Input } from '@/components/ui/Field';
import { PageLoader } from '@/components/ui/Spinner';
import { useDeleteFaqMutation, useDeleteServiceMutation, useListFaqsQuery, useListServicesQuery } from '@/store/slateApi';

function RowActions({ name, onEdit, onDelete }) {
  return (
    <div className="flex shrink-0 gap-1">
      <Button variant="ghost" size="sm" aria-label={`Edit ${name}`} onClick={onEdit}>Edit</Button>
      <Button variant="ghost" size="sm" aria-label={`Delete ${name}`} onClick={onDelete}>Delete</Button>
    </div>
  );
}

export default function KnowledgePage() {
  const { business, role } = useBusiness();
  const allowed = can(role, 'assistants.view');
  const bid = business.id;
  const [search, setSearch] = useState('');
  const term = useDeferredValue(search.trim());
  const faqs = useListFaqsQuery({ bid, search: term }, { skip: !allowed });
  const services = useListServicesQuery({ bid }, { skip: !allowed });
  const [deleteFaq] = useDeleteFaqMutation();
  const [deleteService] = useDeleteServiceMutation();
  const [faq, setFaq] = useState();
  const [service, setService] = useState();
  const [removing, setRemoving] = useState(null); // { label, action }

  if (!allowed) return <NoAccess />;

  return (
    <>
      <PageHeader title="FAQs and services" subtitle="What your assistant can tell visitors, once linked in the Assistant builder" />
      <div className="grid items-start gap-5 p-5 md:p-8 xl:grid-cols-2">
        <Card title="FAQs" action={<Button size="sm" variant="dark" onClick={() => setFaq({})}>Add FAQ</Button>}>
          <Input type="search" aria-label="Search FAQs" placeholder="Search FAQs" maxLength={100} value={search} onChange={(e) => setSearch(e.target.value)} />
          {faqs.error && <div className="mt-4"><ErrorState error={faqs.error} onRetry={faqs.refetch} /></div>}
          {!faqs.data && !faqs.error && <PageLoader />}
          {faqs.data?.length === 0 && (
            <EmptyState title={term ? 'No FAQs match your search' : 'No FAQs yet'}>{!term && 'Add the questions your customers ask most.'}</EmptyState>
          )}
          <ul className="mt-2 divide-y divide-line">
            {faqs.data?.map((f) => (
              <li key={f.id} className="flex items-start justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-semibold break-words">{f.question}</p>
                  <p className="mt-0.5 line-clamp-2 break-words text-muted">{f.answer}</p>
                </div>
                <RowActions name={f.question} onEdit={() => setFaq(f)} onDelete={() => setRemoving({ label: f.question, action: () => deleteFaq({ bid, id: f.id }).unwrap() })} />
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Services" action={<Button size="sm" variant="dark" onClick={() => setService({})}>Add service</Button>}>
          {services.error && <ErrorState error={services.error} onRetry={services.refetch} />}
          {!services.data && !services.error && <PageLoader />}
          {services.data?.length === 0 && <EmptyState title="No services yet">Visitors can only book services you add here.</EmptyState>}
          <ul className="divide-y divide-line">
            {services.data?.map((s) => (
              <li key={s.id} className="flex items-start justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-semibold break-words">{s.name}</p>
                  <p className="text-xs text-muted">{[formatPrice(s.price), `${s.duration_minutes} min`].filter(Boolean).join(' · ')}</p>
                  {s.description && <p className="mt-0.5 break-words text-muted">{s.description}</p>}
                </div>
                <RowActions name={s.name} onEdit={() => setService(s)} onDelete={() => setRemoving({ label: s.name, action: () => deleteService({ bid, id: s.id }).unwrap() })} />
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <FaqModal item={faq} onClose={() => setFaq(undefined)} />
      <ServiceModal item={service} onClose={() => setService(undefined)} />
      <ConfirmModal open={Boolean(removing)} onClose={() => setRemoving(null)} title="Delete this?" onConfirm={() => removing.action()}>
        &ldquo;{removing?.label}&rdquo; will be removed, and your assistant will stop using it. This can&apos;t be undone.
      </ConfirmModal>
    </>
  );
}
