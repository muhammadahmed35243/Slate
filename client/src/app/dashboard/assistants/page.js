'use client';

import { useState } from 'react';
import { useAction } from '@/lib/useAction';
import { can } from '@/lib/roles';
import { useBusiness } from '@/store/hooks';
import { useCreateAssistantMutation, useGetAssistantQuery, useListAssistantsQuery } from '@/store/slateApi';
import { AssistantBuilder } from '@/components/assistant/AssistantBuilder';
import { PageHeader } from '@/components/layout/PageHeader';
import { NoAccess } from '@/components/layout/RoleGate';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState } from '@/components/ui/Card';
import { Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { PageLoader } from '@/components/ui/Spinner';

export default function AssistantsPage() {
  const { business, role } = useBusiness();
  const allowed = can(role, 'assistants.view');
  const bid = business.id;
  const [pickedId, setPickedId] = useState(null);
  const [adding, setAdding] = useState(false);
  const [run, busy] = useAction();
  const [createAssistant] = useCreateAssistantMutation();

  const { currentData: list, error, refetch } = useListAssistantsQuery({ bid }, { skip: !allowed });
  const id = (list?.find((a) => a.id === pickedId) ?? list?.[0])?.id;
  const { currentData: assistant, error: detailError, refetch: refetchDetail } = useGetAssistantQuery({ bid, id }, { skip: !id });

  if (!allowed) return <NoAccess />;

  async function create(e) {
    e.preventDefault();
    const name = new FormData(e.currentTarget).get('name');
    const ok = await run(async () => setPickedId((await createAssistant({ bid, body: { name } }).unwrap()).id), 'Assistant created');
    if (ok) setAdding(false);
  }

  return (
    <>
      <PageHeader title="Assistant builder" subtitle={assistant ? `${assistant.name}, your front desk assistant` : undefined}>
        <Button onClick={() => setAdding(true)}>New assistant</Button>
      </PageHeader>
      <div className="p-5 md:p-8">
        {(error || detailError) && <ErrorState error={error || detailError} onRetry={error ? refetch : refetchDetail} />}
        {list?.length === 0 && (
          <EmptyState title="No assistant yet" action={<Button variant="dark" onClick={() => setAdding(true)}>Create assistant</Button>}>
            Your website widget stays offline until you have an active assistant.
          </EmptyState>
        )}
        {list?.length > 1 && (
          <div role="group" aria-label="Choose an assistant" className="mb-6 flex flex-wrap gap-2">
            {list.map((a) => (
              <button
                key={a.id} type="button" aria-pressed={a.id === id} onClick={() => setPickedId(a.id)}
                className={`flex items-center gap-2 rounded-xl border px-4 py-2 text-sm ${a.id === id ? 'border-ink bg-white font-semibold' : 'border-line'}`}
              >
                {a.name} <Badge tone={a.is_active ? 'good' : 'neutral'}>{a.is_active ? 'Active' : 'Off'}</Badge>
              </button>
            ))}
          </div>
        )}
        {(!list || (id && !assistant)) && !error && !detailError && <PageLoader />}
        {assistant && <AssistantBuilder key={assistant.id} assistant={assistant} onDeleted={() => setPickedId(null)} />}
      </div>
      <Modal open={adding} onClose={() => setAdding(false)} title="New assistant">
        <form onSubmit={create} className="space-y-5">
          <Input label="Assistant name" name="name" required minLength={2} maxLength={60} placeholder="Riya" />
          <Button type="submit" variant="dark" loading={busy}>Create</Button>
        </form>
      </Modal>
    </>
  );
}
