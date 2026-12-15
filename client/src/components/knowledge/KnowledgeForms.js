'use client';

import { useAction } from '@/lib/useAction';
import { useBusiness } from '@/store/hooks';
import { Button } from '@/components/ui/Button';
import { Input, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import {
  useCreateFaqMutation, useCreateServiceMutation, useUpdateFaqMutation, useUpdateServiceMutation,
} from '@/store/slateApi';

const toFaq = (f) => ({ question: f.question, answer: f.answer });
const toService = (f) => ({
  name: f.name,
  description: f.description.trim() || null,
  price: f.price === '' ? null : Number(f.price),
  duration_minutes: Number(f.duration_minutes),
});

// item: undefined = closed, {} = new, an existing row = edit. onSaved gets the saved row.
function KnowledgeModal({ item, onClose, onSaved, noun, toBody, create, update, children }) {
  const { business } = useBusiness();
  const [run, busy] = useAction();

  async function submit(e) {
    e.preventDefault();
    const body = toBody(Object.fromEntries(new FormData(e.currentTarget)));
    const ok = await run(async () => {
      const args = { bid: business.id, body };
      const saved = item.id ? await update({ ...args, id: item.id }).unwrap() : await create(args).unwrap();
      onSaved?.(saved);
    }, `${noun} saved`);
    if (ok) onClose();
  }

  return (
    <Modal open={Boolean(item)} onClose={onClose} title={`${item?.id ? 'Edit' : 'Add'} ${noun === 'FAQ' ? noun : noun.toLowerCase()}`}>
      <form onSubmit={submit} className="space-y-4">
        {children}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="dark" loading={busy}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}

export function FaqModal({ item, ...props }) {
  const [create] = useCreateFaqMutation();
  const [update] = useUpdateFaqMutation();
  return (
    <KnowledgeModal {...{ item, create, update, ...props }} noun="FAQ" toBody={toFaq}>
      <Input label="Question" name="question" defaultValue={item?.question} required minLength={3} maxLength={300} />
      <Textarea label="Answer" name="answer" defaultValue={item?.answer} required maxLength={2000} rows={5} />
    </KnowledgeModal>
  );
}

export function ServiceModal({ item, ...props }) {
  const [create] = useCreateServiceMutation();
  const [update] = useUpdateServiceMutation();
  return (
    <KnowledgeModal {...{ item, create, update, ...props }} noun="Service" toBody={toService}>
      <Input label="Name" name="name" defaultValue={item?.name} required minLength={2} maxLength={120} />
      <Textarea label="Description" name="description" defaultValue={item?.description ?? ''} maxLength={500} />
      <div className="grid grid-cols-2 gap-4">
        <Input label="Price (optional)" name="price" type="number" min="0" max="10000000" step="0.01" defaultValue={item?.price ?? ''} />
        <Input label="Duration (minutes)" name="duration_minutes" type="number" min="5" max="600" defaultValue={item?.duration_minutes ?? 30} required />
      </div>
    </KnowledgeModal>
  );
}
